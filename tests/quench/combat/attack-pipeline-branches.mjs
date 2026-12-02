import { assertTestWorld, getTestScene } from "../_helpers/world.mjs";
import { sweep, register }                from "../_helpers/cleanup.mjs";
import { createTempCharacter }            from "../_helpers/actors.mjs";
import { placeToken }                     from "../_helpers/scenes.mjs";
import { startTempCombat, advanceToActor } from "../_helpers/combat.mjs";
import { createTempWeapon }               from "../_helpers/weapons.mjs";
import { createTempCharm }                from "../_helpers/charms.mjs";
import { stubAttackDialog }               from "../_helpers/dialogs.mjs";
import { stubNotify }                     from "../_helpers/stubs.mjs";
import { stubRollSuccesses }              from "../_helpers/rolls.mjs";
import { waitFor, deleteNewMessages }     from "../_helpers/wait.mjs";

/** Minimal AttackDialog return (see attack-pipeline.mjs). */
function dlg(over = {}) {
  return {
    stunt: 0, advancesMotivation: false, rewardKind: "motes", moteType: "peripheral",
    firstExcDice: 0, secondExcSucc: 0, charmIds: [], ...over
  };
}

/**
 * Attacker (character, Essence 5) with a melee weapon, a defender one cell away and a
 * combat that has the attacker on turn. `defenderType: "npc"` builds an NPC defender
 * from `npcCombat` (system.combat fields) and keeps it out of the combat.
 */
async function setup({
  defenderType = "character", npcCombat = {}, defenderStats = {}, weaponOpts = {},
  attackerStats = {}, cells = 1
} = {}) {
  const attacker = await createTempCharacter({ name: "AtkBr", str: 4, dex: 4, ...attackerStats });
  await attacker.update({ "system.essence.value": 5 });
  let defender;
  if (defenderType === "npc") {
    defender = register(await Actor.create({ name: "DefBrNpc", type: "npc", system: { combat: npcCombat } }));
  } else {
    defender = await createTempCharacter({ name: "DefBr", dex: 3, ...defenderStats });
    await defender.update({ "system.essence.value": 5 });
  }
  const sc = getTestScene();
  await placeToken(attacker, sc, { x: 0, y: 0 });
  await placeToken(defender, sc, { x: 100 * cells, y: 0 });
  const weapon = await createTempWeapon(attacker, { accuracy: 2, damage: 5, range: 0, ...weaponOpts });
  const inCombat = defenderType === "npc" ? [attacker] : [attacker, defender];
  const stubs = defenderType === "npc"
    ? { [attacker.id]: 5 } : { [attacker.id]: 5, [defender.id]: 0 };
  const combat = await startTempCombat(inCombat, { jbStubsByActorId: stubs });
  await advanceToActor(combat, attacker);
  return { attacker, defender, weapon, combat };
}

/** Charm + charm-source weapon pair that rollAttack treats as an instant charm attack. */
async function charmWeapon(attacker, charmOpts = {}, weaponOpts = {}) {
  const charm = await createTempCharm(attacker, { name: "Branch Charm", duration: "instant", ...charmOpts });
  const weapon = await createTempWeapon(attacker, {
    name: "Branch Charm Strike", accuracy: 5, damage: 5,
    charmSource: charm.id, charmDuration: "instant", ...weaponOpts
  });
  return { charm, weapon };
}

async function attack(attacker, weaponId, defender, options = {}) {
  const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
  return ExaltedRoll.rollAttack(attacker, weaponId, { modeIndex: 0, explicitTargetActor: defender, ...options });
}

export function registerAttackPipelineBranches(context) {
  const { describe, it, before, beforeEach, afterEach, assert } = context;

  describe("attack pipeline (branches)", function () {
    let beforeIds;
    before(assertTestWorld);
    beforeEach(() => { beforeIds = new Set(game.messages.map(m => m.id)); });
    afterEach(async () => { await sweep(); await deleteNewMessages(beforeIds); });

    // Fails if: the NPC branch of the target snapshot stops reading system.combat.soak / system.combat.hardness.
    it("[ATTACK-BRANCHES-01] NPC target: soak and hardness come from system.combat", async function () {
      const { attacker, defender, weapon } = await setup({
        defenderType: "npc",
        npcCombat: { soak: { bashing: 6, lethal: 4, aggravated: 2 }, hardness: 3 }
      });
      await stubAttackDialog([dlg()]);
      const msg = await attack(attacker, weapon.id, defender);
      const a = msg.flags.exalted2e.attack;
      assert.equal(a.targetSoak, 4, "lethal soak read from combat.soak.lethal");
      assert.equal(a.targetHardness, 3, "hardness read from combat.hardness");
      assert.equal(a.targetArmorSoak, 0, "NPCs have no armor soak split");
      assert.equal(a.targetId, defender.id);
    });

    // Fails if: aggravated weapons stop bypassing hardness on NPC targets, or read the wrong soak column.
    it("[ATTACK-BRANCHES-02] NPC target + aggravated weapon: aggravated soak column, hardness 0", async function () {
      const { attacker, defender, weapon } = await setup({
        defenderType: "npc",
        npcCombat: { soak: { bashing: 6, lethal: 4, aggravated: 2 }, hardness: 3 },
        weaponOpts: { damageType: "aggravated" }
      });
      await stubAttackDialog([dlg()]);
      const a = (await attack(attacker, weapon.id, defender)).flags.exalted2e.attack;
      assert.equal(a.targetSoak, 2, "aggravated soak column");
      assert.equal(a.targetHardness, 0, "aggravated ignores hardness");
    });

    // Fails if: the Holy upgrade stops re-reading the NPC soak from the aggravated column or zeroing hardness.
    it("[ATTACK-BRANCHES-03] Holy vs Creature of Darkness NPC: soak re-read as aggravated, hardness 0", async function () {
      const { attacker, defender } = await setup({
        defenderType: "npc",
        npcCombat: { soak: { bashing: 6, lethal: 4, aggravated: 1 }, hardness: 5 }
      });
      await defender.createEmbeddedDocuments("ActiveEffect", [{
        name: "Creature of Darkness", disabled: false, transfer: false,
        flags: { exalted2e: { creatureOfDarkness: true } }
      }]);
      const { weapon } = await charmWeapon(attacker, { keywords: ["Holy"] }, { damageType: "lethal" });
      await stubAttackDialog([dlg()]);
      const a = (await attack(attacker, weapon.id, defender)).flags.exalted2e.attack;
      assert.equal(a.damageType, "aggravated", "damage upgraded");
      assert.equal(a.holyUpgraded, true);
      assert.equal(a.targetSoak, 1, "NPC aggravated soak, not the lethal 4");
      assert.equal(a.targetHardness, 0, "hardness zeroed by the upgrade");
    });

    // Fails if: Axiomatic stops upgrading damage against a Creature of the Void, or leaves hardness / the old soak in place.
    it("[ATTACK-BRANCHES-04] Axiomatic vs Creature of the Void character: aggravated, hardness 0, original type kept", async function () {
      const { attacker, defender } = await setup();
      await defender.createEmbeddedDocuments("ActiveEffect", [
        { name: "Void", disabled: false, transfer: false, flags: { exalted2e: { creatureOfVoid: true } } },
        { name: "Hardness", disabled: false, transfer: false,
          changes: [{ key: "system.bonuses.hardnessAdd", type: "add", value: "4" }] }
      ]);
      assert.ok(defender.system.hardness > 0, "precondition: defender has hardness");
      const { weapon } = await charmWeapon(attacker, { keywords: ["Axiomatic"] }, { damageType: "lethal" });
      await stubAttackDialog([dlg()]);
      const a = (await attack(attacker, weapon.id, defender)).flags.exalted2e.attack;
      assert.equal(a.axiomaticUpgraded, true, "axiomaticUpgraded flag");
      assert.equal(a.damageType, "aggravated");
      assert.equal(a.originalDamageType, "lethal");
      assert.equal(a.targetHardness, 0, "aggravated bypasses hardness");
      assert.equal(a.targetSoak, defender.system.totalSoak.aggravated, "soak re-read from the aggravated column");
    });

    // Fails if: Axiomatic upgrades against targets that are not Creatures of the Void.
    it("[ATTACK-BRANCHES-05] Axiomatic without a Void target: no upgrade", async function () {
      const { attacker, defender } = await setup();
      const { weapon } = await charmWeapon(attacker, { keywords: ["Axiomatic"] }, { damageType: "lethal" });
      await stubAttackDialog([dlg()]);
      const a = (await attack(attacker, weapon.id, defender)).flags.exalted2e.attack;
      assert.equal(a.axiomaticUpgraded, false);
      assert.equal(a.damageType, "lethal");
      assert.equal(a.originalDamageType, null);
    });

    // Fails if: Axiomatic stops re-reading NPC soak from combat.soak.aggravated.
    it("[ATTACK-BRANCHES-06] Axiomatic vs Creature of the Void NPC: aggravated NPC soak, hardness 0", async function () {
      const { attacker, defender } = await setup({
        defenderType: "npc",
        npcCombat: { soak: { bashing: 6, lethal: 4, aggravated: 2 }, hardness: 5 }
      });
      await defender.createEmbeddedDocuments("ActiveEffect", [{
        name: "Void", disabled: false, transfer: false, flags: { exalted2e: { creatureOfVoid: true } }
      }]);
      const { weapon } = await charmWeapon(attacker, { keywords: ["Axiomatic"] }, { damageType: "lethal" });
      await stubAttackDialog([dlg()]);
      const a = (await attack(attacker, weapon.id, defender)).flags.exalted2e.attack;
      assert.equal(a.axiomaticUpgraded, true);
      assert.equal(a.targetSoak, 2, "NPC aggravated soak");
      assert.equal(a.targetHardness, 0);
    });

    // Fails if: Undodgeable stops zeroing targetDodgeDV or stops preserving the base for display.
    it("[ATTACK-BRANCHES-07] Undodgeable keyword zeros targetDodgeDV but preserves the base", async function () {
      const { attacker, defender } = await setup();
      const baseDodge = defender.currentDodgeDV;
      assert.ok(baseDodge > 0, "fixture defender has a Dodge DV to zero");
      const { weapon } = await charmWeapon(attacker, { keywords: ["Undodgeable"] });
      await stubAttackDialog([dlg()]);
      const a = (await attack(attacker, weapon.id, defender)).flags.exalted2e.attack;
      assert.equal(a.undodgeable, true);
      assert.equal(a.targetDodgeDV, 0);
      assert.equal(a.targetBaseDodgeDV, baseDodge);
      assert.equal(a.unblockable, false, "Unblockable not implied");
    });

    // Fails if: a passive firstAttackUnexpected charm stops zeroing DVs on the first attack, or keeps doing it on the second.
    it("[ATTACK-BRANCHES-08] firstAttackUnexpected: first attack zeroes both DVs, second does not", async function () {
      const { attacker, defender, weapon } = await setup({ defenderStats: { dex: 5 } });
      assert.ok(defender.currentParryDV > 0, "precondition: non-zero Parry DV");
      await createTempCharm(attacker, {
        name: "Ambusher", charmType: "permanent", duration: "permanent", firstAttackUnexpected: true
      });
      await stubAttackDialog([dlg(), dlg()]);
      const first = (await attack(attacker, weapon.id, defender)).flags.exalted2e.attack;
      assert.equal(first.isUnexpected, true, "first attack unexpected");
      assert.equal(first.targetDodgeDV, 0);
      assert.equal(first.targetParryDV, 0);
      const second = (await attack(attacker, weapon.id, defender)).flags.exalted2e.attack;
      assert.equal(second.isUnexpected, false, "second attack is expected again");
      assert.ok(second.targetParryDV > 0, "Parry DV is the defender's live value again, not 0");
    });

    // Fails if: a supplemental makesAttackUnexpected charm stops zeroing target DVs.
    it("[ATTACK-BRANCHES-09] makesAttackUnexpected supplemental charm zeroes both DVs", async function () {
      const { attacker, defender } = await setup();
      const { charm, weapon } = await charmWeapon(attacker, { makesAttackUnexpected: true });
      await stubAttackDialog([dlg({ charmIds: [charm.id] })]);
      const a = (await attack(attacker, weapon.id, defender)).flags.exalted2e.attack;
      assert.equal(a.isUnexpected, true);
      assert.equal(a.targetDodgeDV, 0);
      assert.equal(a.targetParryDV, 0);
    });

    // Fails if: the damageDrivenPenalty snapshot stops being captured from an activated charm.
    it("[ATTACK-BRANCHES-10] damageDrivenPenalty charm is captured on the attack flags", async function () {
      const { attacker, defender } = await setup();
      const { charm, weapon } = await charmWeapon(attacker, {
        damageDrivenPenalty: { enabled: true, perHL: 2, scope: "physical" }
      });
      await stubAttackDialog([dlg({ charmIds: [charm.id] })]);
      const a = (await attack(attacker, weapon.id, defender)).flags.exalted2e.attack;
      assert.deepEqual(a.damageDrivenPenalty, { perHL: 2, scope: "physical" });
    });

    // Fails if: a Martial charm below its minimum ability stops aborting the attack before the dialog.
    it("[ATTACK-BRANCHES-11] Martial charm below min ability: warns and aborts", async function () {
      const { attacker, defender, weapon } = await setup();
      const charm = await createTempCharm(attacker, {
        name: "Martial Strike", keywords: ["Martial"], ability: "martialArts", minAbility: 3
      });
      assert.equal(attacker.system.abilities.martialArts.value, 0, "precondition: no Martial Arts");
      const warns = stubNotify("warn");
      await stubAttackDialog([]);
      const msg = await attack(attacker, weapon.id, defender, { charmSourceId: charm.id });
      assert.equal(msg, null, "attack aborted");
      assert.equal(warns.length, 1, "one warning shown");
    });

    // Fails if: canBypassMinAbility stops letting a Martial-ready charm through for a Favored/Caste ability.
    it("[ATTACK-BRANCHES-12] Martial-ready charm with a Favored Martial Arts ability bypasses the minimum", async function () {
      const { attacker, defender, weapon } = await setup();
      await attacker.update({ "system.abilities.martialArts.favored": true });
      const charm = await createTempCharm(attacker, {
        name: "Martial-ready Strike", keywords: ["Martial-ready"], ability: "martialArts", minAbility: 3
      });
      const warns = stubNotify("warn");
      await stubAttackDialog([dlg()]);
      const msg = await attack(attacker, weapon.id, defender, { charmSourceId: charm.id });
      assert.ok(msg, "attack proceeded");
      assert.equal(warns.length, 0, "no warning");
    });

    // Fails if: a Martial charm whose style does not allow the weapon stops aborting the attack.
    it("[ATTACK-BRANCHES-13] Martial charm with a style the weapon cannot use: warns and aborts", async function () {
      const { attacker, defender, weapon } = await setup();
      await attacker.createEmbeddedDocuments("Item", [{
        name: "Quench Style", type: "martialartsstyle", system: { weapons: ["Quench Nothing"] }
      }]);
      register(attacker.items.find(i => i.type === "martialartsstyle"));
      const charm = await createTempCharm(attacker, {
        name: "Styled Strike", keywords: ["Martial"], ability: "martialArts", minAbility: 0,
        martialArtsStyleName: "Quench Style"
      });
      const warns = stubNotify("warn");
      await stubAttackDialog([]);
      const msg = await attack(attacker, weapon.id, defender, { charmSourceId: charm.id });
      assert.equal(msg, null, "attack aborted: weapon not in the style");
      assert.equal(warns.length, 1, "one warning shown");
    });

    // Fails if: a Bow-tag attack stops consuming one linked ammo item, or the ammo's damage type / bonus stop overriding the mode.
    it("[ATTACK-BRANCHES-14] Bow attack consumes 1 ammo and applies the ammo damage type and bonus", async function () {
      const { attacker, defender, weapon } = await setup({
        weaponOpts: { range: 50, tags: ["Bow"], damage: 7 }
      });
      const [ammo] = await attacker.createEmbeddedDocuments("Item", [{
        name: "Quench Arrows", type: "ammo", system: { quantity: 3, damageType: "bashing", damageBonus: 2 }
      }]);
      register(ammo);
      await weapon.update({ "system.ammo.selectedAmmoId": ammo.id });
      await stubAttackDialog([dlg()]);
      const a = (await attack(attacker, weapon.id, defender)).flags.exalted2e.attack;
      assert.equal(attacker.items.get(ammo.id).system.quantity, 2, "one arrow spent");
      assert.equal(a.damageType, "bashing", "ammo damage type overrides the weapon's lethal");
      assert.equal(a.weaponDamage, 2, "ammo damageBonus replaces the weapon damage");
    });

    // Fails if: an empty ammo stack stops blocking the attack (or the warning disappears).
    it("[ATTACK-BRANCHES-15] Bow attack with 0 ammo: warns and aborts without a card", async function () {
      const { attacker, defender, weapon } = await setup({ weaponOpts: { range: 50, tags: ["Bow"] } });
      const [ammo] = await attacker.createEmbeddedDocuments("Item", [{
        name: "Empty Quiver", type: "ammo", system: { quantity: 0 }
      }]);
      register(ammo);
      await weapon.update({ "system.ammo.selectedAmmoId": ammo.id });
      const warns = stubNotify("warn");
      await stubAttackDialog([dlg()]);
      const before = game.messages.size;
      const msg = await attack(attacker, weapon.id, defender);
      assert.equal(msg, null);
      assert.equal(warns.length, 1, "no-ammo warning");
      assert.equal(game.messages.size, before, "no attack card posted");
      assert.equal(attacker.items.get(ammo.id).system.quantity, 0, "quantity not driven negative");
    });

    // Fails if: bypassAmmoConsumption stops sparing the ammo stack.
    it("[ATTACK-BRANCHES-16] bypassAmmoConsumption charm leaves the ammo stack untouched", async function () {
      const { attacker, defender, weapon } = await setup({ weaponOpts: { range: 50, tags: ["Bow"] } });
      const [ammo] = await attacker.createEmbeddedDocuments("Item", [{
        name: "Spared Arrows", type: "ammo", system: { quantity: 3 }
      }]);
      register(ammo);
      await weapon.update({ "system.ammo.selectedAmmoId": ammo.id });
      const charm = await createTempCharm(attacker, {
        name: "Endless Quiver", charmType: "supplemental", ability: "melee", bypassAmmoConsumption: true
      });
      await stubAttackDialog([dlg({ charmIds: [charm.id] })]);
      const msg = await attack(attacker, weapon.id, defender);
      assert.ok(msg, "attack proceeded");
      assert.equal(attacker.items.get(ammo.id).system.quantity, 3, "ammo not consumed");
    });

    // Fails if: a dematerialized target stops blocking attacks that cannot harm immaterial beings.
    it("[ATTACK-BRANCHES-17] dematerialized target without harmImmaterial: warns and aborts", async function () {
      const { attacker, defender, weapon } = await setup();
      await defender.toggleStatusEffect("dematerialized", { active: true });
      await waitFor(() => defender.statuses.has("dematerialized"));
      const warns = stubNotify("warn");
      await stubAttackDialog([dlg()]);
      const msg = await attack(attacker, weapon.id, defender);
      assert.equal(msg, null, "attack aborted");
      assert.equal(warns.length, 1, "dematerialized warning");
    });

    // Fails if: an activated harmImmaterial charm stops letting the attack through (and flagging harmImmaterial).
    it("[ATTACK-BRANCHES-18] harmImmaterial charm hits a dematerialized target", async function () {
      const { attacker, defender } = await setup();
      await defender.toggleStatusEffect("dematerialized", { active: true });
      await waitFor(() => defender.statuses.has("dematerialized"));
      const { charm, weapon } = await charmWeapon(attacker, { harmImmaterial: true });
      await stubAttackDialog([dlg({ charmIds: [charm.id] })]);
      const msg = await attack(attacker, weapon.id, defender);
      assert.ok(msg, "attack proceeded");
      assert.equal(msg.flags.exalted2e.attack.harmImmaterial, true);
    });

    // Fails if: the per-attack extra-action charm cost stops being spent (or is recorded wrong on the flags).
    it("[ATTACK-BRANCHES-19] active extra-action charm spends costPerAction motes per attack", async function () {
      const { attacker, defender, weapon } = await setup();
      await attacker.update({ "system.motes.peripheral.value": 20 });
      await createTempCharm(attacker, {
        name: "Extra Action Engine", charmType: "simple", duration: "indefinite", active: true,
        extraActions: { enabled: true, costPerAction: 3, costPerActionHighRate: 0 }
      });
      const before = attacker.system.motes.peripheral.value;
      await stubAttackDialog([dlg({ moteType: "peripheral" })]);
      const a = (await attack(attacker, weapon.id, defender)).flags.exalted2e.attack;
      assert.equal(attacker.system.motes.peripheral.value, before - 3, "3 peripheral motes spent");
      assert.equal(a.extraActionMoteCost, 3);
      assert.equal(a.extraActionMoteType, "peripheral");
    });

    // Fails if: an unaffordable extra-action cost stops cancelling the attack.
    it("[ATTACK-BRANCHES-20] extra-action charm the attacker cannot afford cancels the attack", async function () {
      const { attacker, defender, weapon } = await setup();
      await attacker.update({ "system.motes.peripheral.value": 0, "system.motes.personal.value": 0 });
      await createTempCharm(attacker, {
        name: "Costly Engine", charmType: "simple", duration: "indefinite", active: true,
        extraActions: { enabled: true, costPerAction: 4, costPerActionHighRate: 0 }
      });
      stubNotify("warn"); stubNotify("error");
      await stubAttackDialog([dlg({ moteType: "peripheral" })]);
      const before = game.messages.size;
      const msg = await attack(attacker, weapon.id, defender);
      assert.equal(msg, null, "attack cancelled");
      assert.equal(game.messages.size, before, "no attack card");
    });

    // Fails if: Excellency dice successes stop adding to the attack tally, or the Second Excellency motes stop being spent.
    it("[ATTACK-BRANCHES-21] stubbed dice: 3 successes + 1 Second Excellency = 4, costing 2 motes", async function () {
      const { attacker, defender, weapon } = await setup();
      await attacker.update({ "system.motes.peripheral.value": 20 });
      const motesBefore = attacker.system.motes.peripheral.value;
      const { calls } = stubRollSuccesses([3]);
      await stubAttackDialog([dlg({ secondExcSucc: 1 })]);
      const a = (await attack(attacker, weapon.id, defender)).flags.exalted2e.attack;
      assert.equal(a.successes, 4, "3 dice successes + 1 Second Excellency");
      assert.equal(a.secondExcSuccesses, 1);
      assert.equal(attacker.system.motes.peripheral.value, motesBefore - 2, "2 motes for 1 Second Excellency success");
      assert.equal(calls.length, 1, "one attack roll evaluated");
    });

    // Fails if: a successful Clinch-mode hit stops rolling the control contest and stamping the controller / held flags.
    it("[ATTACK-BRANCHES-22] Clinch mode: winning the control contest stamps controller and held flags", async function () {
      const { attacker, defender, weapon, combat } = await setup({ weaponOpts: { tags: ["Clinch"] } });
      stubRollSuccesses([20, 30, 0]); // attack, attacker control, defender control
      await stubAttackDialog([dlg()]);
      const msg = await attack(attacker, weapon.id, defender);
      assert.ok(msg, "attack card posted");
      const atkC = combat.combatants.find(c => c.actorId === attacker.id);
      const defC = combat.combatants.find(c => c.actorId === defender.id);
      await waitFor(() => combat.combatants.get(atkC.id)?.flags?.exalted2e?.clinch?.role === "controller");
      assert.equal(combat.combatants.get(atkC.id).flags.exalted2e.clinch.heldCombatantId, defC.id);
      assert.equal(combat.combatants.get(defC.id).flags.exalted2e.clinch.role, "held");
    });

    // Fails if: rollAttack stops returning null when the canvas target picker is cancelled with a right click.
    it("[ATTACK-BRANCHES-23] no target and a cancelled canvas picker: attack returns null", async function () {
      if (!canvas?.app?.view) this.skip();
      const { attacker, weapon } = await setup();
      const { stubUserTargets } = await import("../_helpers/rolls.mjs");
      stubUserTargets([]);
      stubNotify("info");
      await stubAttackDialog([]);
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      const pending = ExaltedRoll.rollAttack(attacker, weapon.id, { modeIndex: 0 });
      await waitFor(() => document.body.classList.contains("ex2e-picking-target"));
      window.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      const msg = await pending;
      assert.equal(msg, null, "cancelled picker aborts the attack");
      assert.notOk(document.body.classList.contains("ex2e-picking-target"), "picker cleaned up");
    });

    // Fails if: rollNpcAttack stops reading the NPC target's soak/hardness (hardness stop, hit flag).
    it("[ATTACK-BRANCHES-24] NPC quick attack vs NPC target: hit flag, hardness stop and soak path", async function () {
      const npc = register(await Actor.create({
        name: "BrNpcAtk", type: "npc", system: { attacks: [{ name: "Br Claw", pool: 5, damage: "3L" }] }
      }));
      const hard = register(await Actor.create({
        name: "BrNpcHard", type: "npc", system: { combat: { dodgeDV: 2, parryDV: 2, hardness: 20, soak: { lethal: 4 } } }
      }));
      const soft = register(await Actor.create({
        name: "BrNpcSoft", type: "npc", system: { combat: { dodgeDV: 2, parryDV: 2, hardness: 0, soak: { lethal: 4 } } }
      }));
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      stubRollSuccesses([10, 10, 0]);
      const hardMsg = await ExaltedRoll.rollNpcAttack(npc, 0, { explicitTargetActor: hard });
      assert.equal(hardMsg.flags.exalted2e.npcAttack.hit, true, "10 successes beat DV 2");
      assert.include(hardMsg.content, "20", "hardness 20 shown (damage stopped: 8 + 3 raw <= 20)");
      const softMsg = await ExaltedRoll.rollNpcAttack(npc, 0, { explicitTargetActor: soft });
      assert.equal(softMsg.flags.exalted2e.npcAttack.hit, true);
      const missMsg = await ExaltedRoll.rollNpcAttack(npc, 0, { explicitTargetActor: soft });
      assert.equal(missMsg.flags.exalted2e.npcAttack.hit, false, "0 successes miss DV 2");
    });
  });
}
