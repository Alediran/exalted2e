import { assertTestWorld, getTestScene } from "../_helpers/world.mjs";
import { sweep, cleanupOnAfter } from "../_helpers/cleanup.mjs";
import { createTempCharacter }             from "../_helpers/actors.mjs";
import { placeToken }                      from "../_helpers/scenes.mjs";
import { startTempCombat, advanceToActor } from "../_helpers/combat.mjs";
import { createTempWeapon }                from "../_helpers/weapons.mjs";
import { createTempCharm }                 from "../_helpers/charms.mjs";
import { stubAttackDialog }                from "../_helpers/dialogs.mjs";
import { lastChatMessage }                 from "../_helpers/messages.mjs";

/**
 * Minimal AttackDialog return — production reads `stunt`, `firstExcDice`,
 * `secondExcSucc`, `charmIds`, `moteType`, `advancesMotivation`,
 * `rewardKind`. Anything else is ignored.
 */
function defaultDialogResult(over = {}) {
  return {
    stunt:              0,
    advancesMotivation: false,
    rewardKind:         "motes",
    moteType:           "peripheral",
    firstExcDice:       0,
    secondExcSucc:      0,
    charmIds:           [],
    ...over
  };
}

/**
 * Build a two-actor combat fixture for attack tests. Attacker has the
 * given weapon equipped; defender starts at the given offset (in grid
 * cells, 100px per cell on the test scene).
 *
 * Essence=5 keeps `prepareDerivedData`'s computed motes.*.max above any
 * test's persisted pool values (memory: project_motes_max_overridden_by_derived).
 */
async function setupAttackFixture({
  attackerStats = {},
  defenderStats = {},
  weaponOpts    = {},
  defenderCellsX = 1
} = {}) {
  const attacker = await createTempCharacter({
    name: "Atk", str: 4, dex: 4, ath: 0,
    ...attackerStats
  });
  const defender = await createTempCharacter({
    name: "Def", dex: 3,
    ...defenderStats
  });
  await attacker.update({ "system.essence.value": 5 });
  await defender.update({ "system.essence.value": 5 });
  const sc = getTestScene();
  await placeToken(attacker, sc, { x: 0, y: 0 });
  await placeToken(defender, sc, { x: 100 * defenderCellsX, y: 0 });
  const weapon = await createTempWeapon(attacker, {
    accuracy: 2, damage: 5, range: 0, ...weaponOpts
  });
  const combat = await startTempCombat([attacker, defender], {
    jbStubsByActorId: { [attacker.id]: 5, [defender.id]: 0 }
  });
  await advanceToActor(combat, attacker);
  return { attacker, defender, weapon, combat };
}

export function registerAttackPipelineFocused(context) {
  const { describe, it, before, afterEach, assert } = context;

  describe("attack pipeline (focused)", function () {
    before(assertTestWorld);
    afterEach(sweep);

    // 1. Happy path — rollAttack posts a chat card with the expected snapshot.
    it("[ATTACK-PIPELINE-01] happy path: posts a chat card with the attack snapshot", async function () {
      const { attacker, defender, weapon } = await setupAttackFixture();
      await stubAttackDialog([defaultDialogResult()]);
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      const message = await ExaltedRoll.rollAttack(attacker, weapon.id, {
        modeIndex: 0, explicitTargetActor: defender
      });
      assert.ok(message, "rollAttack returned a ChatMessage");
      const attack = message.flags?.exalted2e?.attack;
      assert.ok(attack, "attack flag present");
      assert.equal(attack.actorId,  attacker.id, "actorId matches attacker");
      assert.equal(attack.targetId, defender.id, "targetId matches defender");
      assert.equal(attack.weaponName, weapon.name, "weaponName matches");
      assert.equal(attack.defense, null, "defense pending (defender hasn't picked yet)");
    });

    // 2. Pool composition: regular weapon = Dex + Ability + Accuracy.
    it("[ATTACK-PIPELINE-02] pool composition: regular weapon adds Dex + Ability + Accuracy", async function () {
      const { attacker, defender, weapon } = await setupAttackFixture({
        attackerStats: { dex: 4 },           // dex 4
        weaponOpts:    { accuracy: 2 }       // accuracy +2
      });
      // Default melee=0; bump it so the pool is large and predictable.
      await attacker.update({ "system.abilities.melee.value": 3 });
      await stubAttackDialog([defaultDialogResult()]);
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      const message = await ExaltedRoll.rollAttack(attacker, weapon.id, {
        modeIndex: 0, explicitTargetActor: defender
      });
      const attack = message.flags?.exalted2e?.attack;
      // 4 dex + 3 melee + 2 accuracy = 9. Wound penalty is 0 by default.
      assert.equal(attack.pool, 9, "pool = 4 (dex) + 3 (melee) + 2 (accuracy)");
    });

    // 3. Instant-charm attack: pool is the charm's accuracy formula directly,
    //    no Dex/Ability auto-add. (charmDuration: "instant" + charmSource flag.)
    it("[ATTACK-PIPELINE-03] instant-charm attack: pool is the full formula, no Dex/Ability addition", async function () {
      const { attacker, defender } = await setupAttackFixture();
      await attacker.update({ "system.abilities.melee.value": 3 });
      // Synthesize a charm + its instant-spawned weapon. We construct the
      // weapon directly with charmSource + charmDuration: "instant" so
      // rollAttack hits the isInstantCharmAttack branch without needing
      // to actually call _rollCharmInstantAttack.
      const charm = await createTempCharm(attacker, {
        name: "Burning Eye", duration: "instant"
      });
      const weapon = await createTempWeapon(attacker, {
        name: "Burning Eye Bolt",
        accuracy:   8,                // full formula = 8 dice
        damage:     6,
        range:      0,
        charmSource:   charm.id,
        charmDuration: "instant"
      });
      await stubAttackDialog([defaultDialogResult()]);
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      const message = await ExaltedRoll.rollAttack(attacker, weapon.id, {
        modeIndex: 0, explicitTargetActor: defender
      });
      const attack = message.flags?.exalted2e?.attack;
      // Pool is just the accuracy (8) — no Dex (4) or melee (3) added.
      assert.equal(attack.pool, 8, "pool = effectiveAccuracy only (no dex/melee)");
      // Damage snapshot should NOT add Strength on instant-charm attacks.
      assert.equal(attack.addStrength, false, "addStrength=false for instant-charm");
    });

    // 4. Range check: melee in range (1 grid space).
    it("[ATTACK-PIPELINE-04] range: melee weapon attacking 1 cell away proceeds", async function () {
      const { attacker, defender, weapon } = await setupAttackFixture({
        defenderCellsX: 1                    // 1 cell apart
      });
      await stubAttackDialog([defaultDialogResult()]);
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      const message = await ExaltedRoll.rollAttack(attacker, weapon.id, {
        modeIndex: 0, explicitTargetActor: defender
      });
      assert.ok(message, "attack proceeded (1 cell ≤ 1 cell melee reach)");
    });

    // 5. Range check: melee out of range — rollAttack returns null.
    // Fails if: checkAttackRange stops rejecting out-of-reach melee targets (the empty stub queue throws at AttackDialog.prompt, or a card is returned).
    it("[ATTACK-PIPELINE-05] range: melee weapon attacking 3 cells away aborts", async function () {
      const { attacker, defender, weapon } = await setupAttackFixture({
        defenderCellsX: 3                    // 3 cells apart, melee maxes at 1
      });
      // Empty queue: if rollAttack reaches AttackDialog.prompt the stub throws
      // immediately (queue exhausted) instead of opening the real dialog.
      await stubAttackDialog([]);
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      const message = await ExaltedRoll.rollAttack(attacker, weapon.id, {
        modeIndex: 0, explicitTargetActor: defender
      });
      assert.equal(message, null, "rollAttack returned null on out-of-range");
    });

    // 6. Reach modifier: 2 cells away with Reach tag is in range.
    it("[ATTACK-PIPELINE-06] range: Reach tag extends melee from 1 to 2 cells", async function () {
      const { attacker, defender, weapon } = await setupAttackFixture({
        defenderCellsX: 2,
        weaponOpts:     { tags: ["Reach"] }
      });
      await stubAttackDialog([defaultDialogResult()]);
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      const message = await ExaltedRoll.rollAttack(attacker, weapon.id, {
        modeIndex: 0, explicitTargetActor: defender
      });
      assert.ok(message, "Reach weapon at 2 cells in range");
    });

    // 7. Onslaught: defender accrues +1 onslaught after being attacked.
    it("[ATTACK-PIPELINE-07] onslaught: defender accrues an onslaught DV penalty after the attack", async function () {
      const { attacker, defender, weapon } = await setupAttackFixture();
      await stubAttackDialog([defaultDialogResult()]);
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      await ExaltedRoll.rollAttack(attacker, weapon.id, {
        modeIndex: 0, explicitTargetActor: defender
      });
      const onslaughtAe = defender.effects.find(e =>
        !e.disabled && e.flags?.exalted2e?.dvPenalty?.type === "onslaught"
      );
      assert.ok(onslaughtAe, "onslaught AE stamped on defender");
      assert.equal(onslaughtAe.flags.exalted2e.dvPenalty.value, 1,
        "onslaught value = 1 after the first attack");
    });

    // 8. Holy + Creature of Darkness upgrades damage to aggravated.
    it("[ATTACK-PIPELINE-08] Holy + CoD: damage type upgrades to aggravated and holyUpgraded=true", async function () {
      const { attacker, defender } = await setupAttackFixture();
      // Mark the defender as a Creature of Darkness (per CLAUDE.md, this is
      // a flag-based AE — not in CONFIG.statusEffects).
      await defender.createEmbeddedDocuments("ActiveEffect", [{
        name: "Creature of Darkness",
        flags: { exalted2e: { creatureOfDarkness: true } },
        disabled: false,
        transfer: false
      }]);
      // Holy charm + a charm-source weapon (weapons never carry Holy in 2e —
      // it's always charm-sourced). The weapon damage type starts as lethal;
      // Holy + CoD upgrades it to aggravated.
      const charm = await createTempCharm(attacker, {
        name: "Sun's Wrath", keywords: ["Holy"], duration: "instant"
      });
      const weapon = await createTempWeapon(attacker, {
        name: "Sun's Wrath Strike",
        accuracy: 5, damage: 5, damageType: "lethal",
        charmSource: charm.id, charmDuration: "instant"
      });
      await stubAttackDialog([defaultDialogResult()]);
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      const message = await ExaltedRoll.rollAttack(attacker, weapon.id, {
        modeIndex: 0, explicitTargetActor: defender
      });
      const attack = message.flags?.exalted2e?.attack;
      assert.equal(attack.damageType, "aggravated", "damage type upgraded");
      assert.equal(attack.holyUpgraded, true,      "holyUpgraded flag set");
      assert.equal(attack.originalDamageType, "lethal",
        "originalDamageType preserved for the strike-through display");
      assert.equal(attack.targetHardness, 0,
        "aggravated bypasses hardness");
    });

    // 9. Unblockable keyword: targetParryDV forced to 0, base preserved.
    // Fails if: Unblockable stops zeroing targetParryDV, or targetBaseParryDV stops snapshotting the defender's pre-zero currentParryDV.
    it("[ATTACK-PIPELINE-09] Unblockable keyword zeros targetParryDV but preserves the base", async function () {
      const { attacker, defender } = await setupAttackFixture();
      const expectedBaseParry = defender.currentParryDV;
      assert.ok(expectedBaseParry > 0, "fixture defender has a non-zero Parry DV to zero out");
      const charm = await createTempCharm(attacker, {
        name: "Unstoppable Strike",
        keywords: ["Unblockable"],
        duration: "instant"
      });
      const weapon = await createTempWeapon(attacker, {
        name: "Unstoppable Bolt",
        accuracy: 5, damage: 5,
        charmSource: charm.id, charmDuration: "instant"
      });
      await stubAttackDialog([defaultDialogResult()]);
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      const message = await ExaltedRoll.rollAttack(attacker, weapon.id, {
        modeIndex: 0, explicitTargetActor: defender
      });
      const attack = message.flags?.exalted2e?.attack;
      assert.equal(attack.unblockable, true, "unblockable flag set");
      assert.equal(attack.targetParryDV, 0,  "targetParryDV zeroed");
      // The base DV should match what the defender's currentParryDV returned
      // before the zero-out — non-zero for a normal defender.
      assert.equal(attack.targetBaseParryDV, expectedBaseParry,
        "targetBaseParryDV preserved for display (equals defender's pre-zero currentParryDV)");
    });

    // 10. Soak/hardness snapshot lives on the attack card flags.
    it("[ATTACK-PIPELINE-10] snapshot: target soak and hardness land on the attack flags", async function () {
      const { attacker, defender, weapon } = await setupAttackFixture({
        defenderStats: { sta: 4 }
      });
      // Bump defender stamina so soak is non-trivial. Computed soak depends
      // on essence/exalt type/armor, but for the purpose of this test we
      // just verify that whatever the defender's current soak IS, it lands
      // on the snapshot.
      const expectedSoak = defender.system?.totalSoak?.[
        weapon.system.modes[0].damageType
      ] ?? 0;
      const expectedHardness = defender.system?.hardness ?? 0;
      await stubAttackDialog([defaultDialogResult()]);
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      const message = await ExaltedRoll.rollAttack(attacker, weapon.id, {
        modeIndex: 0, explicitTargetActor: defender
      });
      const attack = message.flags?.exalted2e?.attack;
      assert.equal(attack.targetSoak,     expectedSoak,
        "targetSoak matches defender's current totalSoak[damageType]");
      assert.equal(attack.targetHardness, expectedHardness,
        "targetHardness matches defender's current hardness");
      // Sanity: lastChatMessage() finds the attack card we just made.
      const card = lastChatMessage();
      assert.equal(card?.id, message.id, "lastChatMessage returns the attack card");
    });

    // 56. dvHalving: supplemental charm halves both Dodge DV and Parry DV in snapshot.
    it("[ATTACK-PIPELINE-12] dvHalving: charm halves both dodge and parry DV in the attack snapshot", async function () {
      const { attacker, defender, weapon: _baseWeapon } = await setupAttackFixture();
      const baseDodge  = defender.currentDodgeDV ?? 0;
      const baseParry  = defender.currentParryDV ?? 0;

      const charm = await createTempCharm(attacker, {
        name: "Crushing Wave", dvHalving: true, duration: "instant"
      });
      const weapon = await createTempWeapon(attacker, {
        name: "Crushing Wave Strike",
        accuracy: 5, damage: 5,
        charmSource: charm.id, charmDuration: "instant"
      });
      await stubAttackDialog([defaultDialogResult({ charmIds: [charm.id] })]);
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      const message = await ExaltedRoll.rollAttack(attacker, weapon.id, {
        modeIndex: 0, explicitTargetActor: defender
      });
      const attack = message.flags?.exalted2e?.attack;
      assert.equal(attack.targetDodgeDV, Math.floor(baseDodge / 2),
        "dodge DV halved (floor)");
      assert.equal(attack.targetParryDV, Math.floor(baseParry / 2),
        "parry DV halved (floor)");
    });

    // 57. halvesParryDV: only parry DV is halved; dodge DV unchanged.
    it("[ATTACK-PIPELINE-13] halvesParryDV: only parry DV halved, dodge DV unchanged", async function () {
      const { attacker, defender, weapon: _baseWeapon } = await setupAttackFixture();
      const baseDodge = defender.currentDodgeDV ?? 0;
      const baseParry = defender.currentParryDV ?? 0;

      const charm = await createTempCharm(attacker, {
        name: "Ferocious Bite", halvesParryDV: true, duration: "instant"
      });
      const weapon = await createTempWeapon(attacker, {
        name: "Ferocious Strike",
        accuracy: 5, damage: 5,
        charmSource: charm.id, charmDuration: "instant"
      });
      await stubAttackDialog([defaultDialogResult({ charmIds: [charm.id] })]);
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      const message = await ExaltedRoll.rollAttack(attacker, weapon.id, {
        modeIndex: 0, explicitTargetActor: defender
      });
      const attack = message.flags?.exalted2e?.attack;
      assert.equal(attack.targetDodgeDV, baseDodge,
        "dodge DV unchanged by halvesParryDV");
      assert.equal(attack.targetParryDV, Math.floor(baseParry / 2),
        "parry DV halved (floor)");
    });

    // 58. ignoresHardness: supplemental charm zeros hardness in the snapshot.
    it("[ATTACK-PIPELINE-14] ignoresHardness: charm zeros hardness even when defender has hardness > 0", async function () {
      const { attacker, defender } = await setupAttackFixture();
      // Give the defender hardness via an AE (system.hardness is derived — direct update is overwritten).
      await defender.createEmbeddedDocuments("ActiveEffect", [{
        name: "Test Hardness", disabled: false, transfer: false,
        changes: [{ key: "system.bonuses.hardnessAdd", type: "add", value: "4" }]
      }]);
      assert.ok(defender.system.hardness > 0, "precondition: defender has hardness > 0");

      const charm = await createTempCharm(attacker, {
        name: "Shell Crusher", ignoresHardness: true, duration: "instant"
      });
      const weapon = await createTempWeapon(attacker, {
        name: "Shell Crusher Strike",
        accuracy: 5, damage: 8, damageType: "lethal",
        charmSource: charm.id, charmDuration: "instant"
      });
      await stubAttackDialog([defaultDialogResult({ charmIds: [charm.id] })]);
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      const message = await ExaltedRoll.rollAttack(attacker, weapon.id, {
        modeIndex: 0, explicitTargetActor: defender
      });
      const attack = message.flags?.exalted2e?.attack;
      assert.equal(attack.targetHardness, 0, "hardness zeroed by ignoresHardness charm");
    });

    // 59. targetNumberReduction: snapshot carries the reduced target number.
    it("[ATTACK-PIPELINE-15] targetNumberReduction: snapshot targetNumber equals 7 minus reduction (min 5)", async function () {
      const { attacker, defender } = await setupAttackFixture();

      const charm = await createTempCharm(attacker, {
        name: "Preternatural Accuracy", targetNumberReduction: 2, duration: "instant"
      });
      const weapon = await createTempWeapon(attacker, {
        name: "Preternatural Strike",
        accuracy: 5, damage: 5,
        charmSource: charm.id, charmDuration: "instant"
      });
      await stubAttackDialog([defaultDialogResult({ charmIds: [charm.id] })]);
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      const message = await ExaltedRoll.rollAttack(attacker, weapon.id, {
        modeIndex: 0, explicitTargetActor: defender
      });
      const attack = message.flags?.exalted2e?.attack;
      assert.equal(attack.targetNumber, 5, "targetNumber = 7 - 2 = 5");
    });

    // 60. onslaughtMultiplier: defender accrues multiplier onslaught stacks.
    it("[ATTACK-PIPELINE-16] onslaughtMultiplier=2: defender accrues 2 onslaught stacks", async function () {
      const { attacker, defender } = await setupAttackFixture();

      const charm = await createTempCharm(attacker, {
        name: "Swarm Technique", onslaughtMultiplier: 2, duration: "instant"
      });
      const weapon = await createTempWeapon(attacker, {
        name: "Swarm Strike",
        accuracy: 5, damage: 5,
        charmSource: charm.id, charmDuration: "instant"
      });
      await stubAttackDialog([defaultDialogResult({ charmIds: [charm.id] })]);
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      await ExaltedRoll.rollAttack(attacker, weapon.id, {
        modeIndex: 0, explicitTargetActor: defender
      });
      const onslaughtAe = defender.effects.find(e =>
        !e.disabled && e.flags?.exalted2e?.dvPenalty?.type === "onslaught"
      );
      assert.ok(onslaughtAe, "onslaught AE stamped on defender");
      assert.equal(onslaughtAe.flags.exalted2e.dvPenalty.value, 2,
        "onslaught value = 2 (multiplier=2 yields 2 stacks)");
    });

    // 61. incomingAttackDicePenalty: defender's permanent charm reduces attacker pool.
    it("[ATTACK-PIPELINE-17] incomingAttackDicePenalty: defender passive charm reduces attacker pool", async function () {
      const { attacker, defender, weapon } = await setupAttackFixture({
        attackerStats: { dex: 4 }
      });
      await attacker.update({ "system.abilities.melee.value": 3 });

      // Baseline pool with no penalty
      await stubAttackDialog([defaultDialogResult()]);
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      const baseMsg = await ExaltedRoll.rollAttack(attacker, weapon.id, {
        modeIndex: 0, explicitTargetActor: defender
      });
      const basePool = baseMsg.flags?.exalted2e?.attack?.pool;

      // Add permanent charm to DEFENDER imposing incoming attack penalty
      await createTempCharm(defender, {
        name: "Tiger Stance", incomingAttackDicePenalty: 2,
        charmType: "permanent", duration: "permanent"
      });

      await stubAttackDialog([defaultDialogResult()]);
      const penaltyMsg = await ExaltedRoll.rollAttack(attacker, weapon.id, {
        modeIndex: 0, explicitTargetActor: defender
      });
      const penaltyPool = penaltyMsg.flags?.exalted2e?.attack?.pool;
      assert.equal(penaltyPool, basePool - 2,
        "attacker pool reduced by 2 when defender has incomingAttackDicePenalty=2");
    });

    // 55. Infinite Mastery discount: 6 committed motes → floor(6/2)=3 mote discount.
    it("[ATTACK-PIPELINE-18] Infinite Mastery discount reduces total Excellency cost in rollAttack", async function () {
      const { attacker, defender, weapon } = await setupAttackFixture();
      await attacker.update({ "system.exaltType": "solar" });
      // 6 committed motes → discount = floor(6/2) = 3
      // 2 Second Exc successes = 4m raw; after 3m discount = 1m spent
      await attacker.createEmbeddedDocuments("ActiveEffect", [{
        name: "Infinite Melee Mastery",
        transfer: false,
        flags: { exalted2e: { masteryCommitment: 6, masteryAbility: "melee" } }
      }]);
      await attacker.update({ "system.motes.peripheral.value": 20 });
      const motesBefore = attacker.system.motes.peripheral.value;

      await stubAttackDialog([defaultDialogResult({ secondExcSucc: 2, moteType: "peripheral" })]);
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      await ExaltedRoll.rollAttack(attacker, weapon.id, { explicitTargetActor: defender });

      // raw = 2×2 = 4m; discount = 3m; net = max(0, 4-3) = 1m
      assert.equal(
        attacker.system.motes.peripheral.value,
        motesBefore - 1,
        "2 Second Exc successes cost 1m after 3m mastery discount (not 4m)"
      );
    });

    // Specialty chips: the dialog is offered the mode ability's named specialties.
    it("[ATTACK-PIPELINE-19] rollAttack offers the mode ability's specialties; an Instant charm weapon offers none", async function () {
      const { attacker, defender, weapon } = await setupAttackFixture();
      await attacker.update({ "system.abilities.melee.specialties": [{ name: "Swords", value: 1 }, { name: "", value: 1 }] });
      const { AttackDialog } = await import("../../../module/rolls/attack-dialog.mjs");
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      const seen = [];
      const orig = AttackDialog.prompt;
      cleanupOnAfter(() => { AttackDialog.prompt = orig; });
      AttackDialog.prompt = async (opts) => { seen.push(opts); return defaultDialogResult(); };

      await ExaltedRoll.rollAttack(attacker, weapon.id, { modeIndex: 0, explicitTargetActor: defender });
      assert.deepEqual(seen[0].specialties, [{ name: "Swords", value: 1 }], "named melee specialty only");
      assert.equal(seen[0].basePool, seen[0].pool, "basePool is the pool without a specialty");

      const charm = await createTempCharm(attacker, { name: "Burning Eye", duration: "instant" });
      const bolt = await createTempWeapon(attacker, {
        name: "Bolt", accuracy: 8, damage: 6, range: 0, charmSource: charm.id, charmDuration: "instant"
      });
      await ExaltedRoll.rollAttack(attacker, bolt.id, { modeIndex: 0, explicitTargetActor: defender });
      assert.deepEqual(seen[1].specialties, [], "instant charm weapon has no specialties");
    });

    it("[ATTACK-PIPELINE-20] a picked specialty adds its value to the attack pool and the snapshot", async function () {
      const { attacker, defender, weapon } = await setupAttackFixture({ weaponOpts: { accuracy: 2 } });
      await attacker.update({ "system.abilities.melee.value": 3 });
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");

      await stubAttackDialog([defaultDialogResult()]);
      const plain = await ExaltedRoll.rollAttack(attacker, weapon.id, { explicitTargetActor: defender });
      const plainAttack = plain.flags.exalted2e.attack;

      const spec = { name: "Swords", value: 1 };
      await stubAttackDialog([defaultDialogResult({ specialty: spec })]);
      const picked = await ExaltedRoll.rollAttack(attacker, weapon.id, { explicitTargetActor: defender });
      const pickedAttack = picked.flags.exalted2e.attack;

      assert.equal(pickedAttack.pool, plainAttack.pool + 1, "pool is one die higher with the specialty");
      assert.deepEqual(pickedAttack.specialty, spec, "snapshot records the specialty");
      assert.equal(plainAttack.specialty, null, "no specialty recorded when none picked");
    });
  });
}
