import { assertTestWorld }                from "../_helpers/world.mjs";
import { sweep, register, cleanupOnAfter } from "../_helpers/cleanup.mjs";
import { stubStep2SocialDefense }         from "../_helpers/dialogs.mjs";
import { createTempCharacter }            from "../_helpers/actors.mjs";
import { addIntimacy, addMotivation }     from "../_helpers/intimacies.mjs";
import { createTempCharm }               from "../_helpers/charms.mjs";
import { waitFor } from "../_helpers/wait.mjs";

// Poll for a condition and return the result when it becomes truthy.
/**
 * Build attacker + defender pair for social-attack tests. Both essence=5
 * for pool/MDV headroom (memory: project_motes_max_overridden_by_derived).
 *
 * Default attacker: Cha 4, Pre 3, App 2.
 * Default defender: Wit 2, no motivation, no intimacies, default virtues 1.
 *   → Dodge MDV = floor((wp 5 + wit 2) / 2) = 3 (with default character).
 */
async function setupSocialFixture({ attackerOpts = {}, defenderOpts = {} } = {}) {
  const attacker = await createTempCharacter({
    name: "Smooth", cha: 4, app: 2,
    ...attackerOpts
  });
  const defender = await createTempCharacter({
    name: "Mark", wit: 2,
    ...defenderOpts
  });
  await attacker.update({
    "system.essence.value": 5,
    "system.abilities.presence.value":     3,
    "system.abilities.performance.value":  3,
    "system.abilities.investigation.value":3,
    "system.abilities.bureaucracy.value":  3
  });
  await defender.update({
    "system.essence.value":  5,
    "system.willpower.value": 5,
    "system.willpower.max":   5
  });
  return { attacker, defender };
}

/** The live chat-log button inside a rendered card (the production render hook binds it). */
function cardButton(messageId, selector) {
  return document.querySelector(`[data-message-id="${messageId}"]`)?.querySelector?.(selector) ?? null;
}

/** Set the world intimacy-intensity setting for one test; restored by sweep. */
async function useIntensitySetting(value) {
  const prev = game.settings.get("exalted2e", "useIntimacyIntensity");
  if (prev === value) return;
  cleanupOnAfter(() => game.settings.set("exalted2e", "useIntimacyIntensity", prev));
  await game.settings.set("exalted2e", "useIntimacyIntensity", value);
}

/**
 * Drive the real erode pipeline against `intimacy`: post the social attack (40 stunt dice so it
 * hits), click the card's Step-2 button (dialog stubbed to "no charms"), then click the card's
 * Accept button. The ablation logic under test is the Accept handler in hooks/chat-cards.mjs.
 * Returns the message's resolution record.
 */
async function acceptErode(attacker, defender, intimacy) {
  const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
  const card = await ExaltedRoll.rollSocialAttack(attacker, {
    defender, attribute: "charisma", ability: "presence",
    intent: "erode", subject: intimacy.name,
    claims: { opposingIntimacyId: intimacy.id }, stuntDice: 40
  });
  register(card);
  await stubStep2SocialDefense([{ charmIds: [], firstExcDice: 0, secondExcSucc: 0, moteType: "peripheral" }]);
  const step2 = await waitFor(() => cardButton(card.id, ".btn-social-step2"));
  step2.click();
  await waitFor(() => game.messages.get(card.id)?.flags?.exalted2e?.socialAttack?.step2Resolved === true);
  if (game.messages.get(card.id).flags.exalted2e.socialAttack.hit !== true) {
    throw new Error("acceptErode: precondition failed, the stunted attack did not hit");
  }
  const accept = await waitFor(() => cardButton(card.id, ".btn-social-accept"));
  accept.click();
  await waitFor(() => game.messages.get(card.id)?.flags?.exalted2e?.socialAttack?.resolution);
  return game.messages.get(card.id).flags.exalted2e.socialAttack.resolution;
}

export function registerSocialAttackFocused(context) {
  const { describe, it, before, afterEach, assert } = context;

  describe("social attack pipeline (focused)", function () {
    before(assertTestWorld);
    afterEach(sweep);

    // 1. Happy path — rollSocialAttack posts a chat card with the snapshot.
    it("[SOCIAL-ATTACK-01] happy path: posts a social card with the expected snapshot", async function () {
      const { attacker, defender } = await setupSocialFixture();
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      const message = await ExaltedRoll.rollSocialAttack(attacker, {
        defender, attribute: "charisma", ability: "presence",
        intent: "build", subject: "Friendship",
        claims: {}
      });
      assert.ok(message, "rollSocialAttack returned a ChatMessage");
      const ledger = message.flags?.exalted2e?.socialAttack;
      assert.ok(ledger, "socialAttack flag present (NOT 'attack' — that's physical)");
      assert.equal(ledger.attackerId, attacker.id);
      assert.equal(ledger.defenderId, defender.id);
      assert.equal(ledger.intent,     "build");
      assert.equal(ledger.step2Resolved, false,
        "step2Resolved=false; defender hasn't picked yet");
    });

    // 2. Pool composition: attribute + ability (no excellency, no stunt).
    it("[SOCIAL-ATTACK-02] pool composition: Charisma + Presence (clean baseline)", async function () {
      const { attacker, defender } = await setupSocialFixture();
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      const message = await ExaltedRoll.rollSocialAttack(attacker, {
        defender, attribute: "charisma", ability: "presence",
        intent: "build", claims: {}
      });
      const ledger = message.flags.exalted2e.socialAttack;
      // 4 cha + 3 presence = 7. No wound, internal, external by default.
      assert.equal(ledger.pool, 7, "pool = 4 (cha) + 3 (presence)");
      assert.equal(ledger.attributeValue, 4);
      assert.equal(ledger.abilityValue,   3);
    });

    // 3. Pool composition with stunt dice + first excellency.
    it("[SOCIAL-ATTACK-03] pool composition: stunt + firstExcellency add to the pool", async function () {
      const { attacker, defender } = await setupSocialFixture();
      // Bump motes so excellency mote spend doesn't fail.
      await attacker.update({
        "system.motes.peripheral.value": 30,
        "system.motes.peripheral.max":   30
      });
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      const message = await ExaltedRoll.rollSocialAttack(attacker, {
        defender, attribute: "charisma", ability: "presence",
        intent: "build", claims: {},
        stuntDice: 2, firstExcDice: 3, moteType: "peripheral"
      });
      const ledger = message.flags.exalted2e.socialAttack;
      // 4 cha + 3 pre + 2 stunt + 3 firstExc = 12.
      assert.equal(ledger.pool, 12, "pool = 4 + 3 + 2 + 3");
      assert.equal(ledger.attackerExcMoteCost, 3, "first excellency dice = 3 motes");
      assert.equal(attacker.system.motes.peripheral.value, 27,
        "3 motes spent for first excellency");
    });

    // 4. Allowed abilities: Performance produces a card with the expected pool.
    //    (Per project_socialize_is_social_stealth: rollSocialAttack itself
    //    accepts any ability — Socialize rejection lives in the dialog. We
    //    verify the four allowed abilities compose correctly here.)
    it("[SOCIAL-ATTACK-04] ability=Performance produces pool composition with the right ability value", async function () {
      const { attacker, defender } = await setupSocialFixture();
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      const message = await ExaltedRoll.rollSocialAttack(attacker, {
        defender, attribute: "manipulation", ability: "performance",
        intent: "compel", claims: {}
      });
      const ledger = message.flags.exalted2e.socialAttack;
      // 2 manipulation (default) + 3 performance = 5.
      assert.equal(ledger.pool, 5);
      assert.equal(ledger.abilityLabel.toLowerCase().includes("performance"), true,
        "ability label localized to performance");
    });

    // 5. Positive intimacy claim verification.
    it("[SOCIAL-ATTACK-05] supportingIntimacy: claim verified when defender has a positive intimacy", async function () {
      const { attacker, defender } = await setupSocialFixture();
      const posInt = await addIntimacy(defender, { positive: true,  subject: "Smooth" });
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      const message = await ExaltedRoll.rollSocialAttack(attacker, {
        defender, attribute: "charisma", ability: "presence",
        intent: "build", claims: { supportingIntimacyId: posInt.id }
      });
      const ledger = message.flags.exalted2e.socialAttack;
      assert.equal(ledger.claimsVerified.supportingIntimacy, true,
        "claim verified against defender's positive intimacy");
      // Supporting intimacy contributes -1 to stackingMod (lowers MDV).
      assert.equal(ledger.stackingMod, -1, "stackingMod = -1 (best supporting alone)");
    });

    // 6. Negative intimacy claim.
    it("[SOCIAL-ATTACK-06] opposingIntimacy: claim verified when defender has a negative intimacy", async function () {
      const { attacker, defender } = await setupSocialFixture();
      const negInt = await addIntimacy(defender, { positive: false, subject: "Smooth" });
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      const message = await ExaltedRoll.rollSocialAttack(attacker, {
        defender, attribute: "charisma", ability: "presence",
        intent: "build", claims: { opposingIntimacyId: negInt.id }
      });
      const ledger = message.flags.exalted2e.socialAttack;
      assert.equal(ledger.claimsVerified.opposingIntimacy, true);
      assert.equal(ledger.stackingMod, 1, "stackingMod = +1 (best opposing alone)");
    });

    // 7. Motivation claim verified.
    it("[SOCIAL-ATTACK-07] supportingMotivation: claim verified when defender has a motivation", async function () {
      const { attacker, defender } = await setupSocialFixture();
      await addMotivation(defender, "Reclaim my throne");
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      const message = await ExaltedRoll.rollSocialAttack(attacker, {
        defender, attribute: "charisma", ability: "presence",
        intent: "build", claims: { supportingMotivation: true }
      });
      const ledger = message.flags.exalted2e.socialAttack;
      assert.equal(ledger.claimsVerified.supportingMotivation, true);
      assert.equal(ledger.stackingMod, -3, "supportingMotivation = -3");
    });

    // 8. Net-sum stacking: best supporting + best opposing combine.
    it("[SOCIAL-ATTACK-08] net-sum stacking: best supporting + best opposing combine", async function () {
      const { attacker, defender } = await setupSocialFixture();
      const posInt = await addIntimacy(defender, { positive: true,  subject: "Smooth" });  // -1
      const negInt = await addIntimacy(defender, { positive: false, subject: "Smooth" });  // +1
      await addMotivation(defender, "Reclaim my throne");                                  // -3 if claimed
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      const message = await ExaltedRoll.rollSocialAttack(attacker, {
        defender, attribute: "charisma", ability: "presence", intent: "build",
        claims: {
          supportingIntimacyId: posInt.id,  // best supporting = -1
          supportingMotivation: true,        // best supporting = -3 (overrides -1)
          opposingIntimacyId:   negInt.id   // best opposing = +1
        }
      });
      const ledger = message.flags.exalted2e.socialAttack;
      // best supporting: min(-1, -3) = -3
      // best opposing:   max(+1)     = +1
      // total: -3 + 1 = -2
      assert.equal(ledger.stackingMod, -2, "best supporting (-3) + best opposing (+1)");
    });

    // 9. Appearance delta: higher attacker App lowers defender MDV.
    it("[SOCIAL-ATTACK-09] appearance delta: attacker App > defender App lowers MDV", async function () {
      const { attacker, defender } = await setupSocialFixture({
        attackerOpts: { app: 5 },        // App 5
        defenderOpts: { app: 2 }         // App 2 → delta 3
      });
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      const message = await ExaltedRoll.rollSocialAttack(attacker, {
        defender, attribute: "charisma", ability: "presence",
        intent: "build", claims: {}
      });
      const ledger = message.flags.exalted2e.socialAttack;
      // computeMdvShiftFromApp: clamped delta = min(3, 5-2) = 3, returns -3
      // (negative shift = MDV decrease).
      assert.equal(ledger.mdvShiftFromApp, -3,
        "App 5 vs 2 → -3 MDV shift (clamped at ±3)");
    });

    // 10. Natural cap: defender's wpDrainedNatural >= 2 forces auto-fail.
    it("[SOCIAL-ATTACK-10] natural cap: defender's wpDrainedNatural >= 2 forces autoFailedByNaturalCap=true", async function () {
      const { attacker, defender } = await setupSocialFixture();
      // Pre-stamp the per-scene flag so this attack hits the cap.
      await defender.update({
        [`flags.exalted2e.socialScene.${attacker.id}.wpDrainedNatural`]: 2
      });
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      const message = await ExaltedRoll.rollSocialAttack(attacker, {
        defender, attribute: "charisma", ability: "presence",
        intent: "build", claims: {}
      });
      const ledger = message.flags.exalted2e.socialAttack;
      assert.equal(ledger.autoFailedByNaturalCap, true,
        "autoFailedByNaturalCap=true when wpDrainedNatural reached the cap");
    });

    // ── Ablation track ─────────────────────────────────────────────────────

    // Fails if: the Accept handler stops incrementing ablationDamage on a targeted intimacy
    // while the conviction boxes are not yet full (or weakens it too early).
    it("[SOCIAL-ATTACK-11] ablationDamage field persists and can be updated via item.update", async function () {
      this.timeout(15000);
      await useIntensitySetting(false);
      const { attacker, defender } = await setupSocialFixture();
      await defender.update({
        "system.virtues.conviction.value":   3,
        "system.virtues.conviction.current": 3
      });
      const intimacy = await addIntimacy(defender, {
        name: "Test Tie", positive: false, strength: 3, ablationDamage: 0
      });
      assert.equal(intimacy.system.ablationDamage, 0, "starts at 0");

      const resolution = await acceptErode(attacker, defender, intimacy);

      assert.equal(resolution.outcome, "accepted-ablation", "boxes not full: ablation only");
      assert.equal(resolution.ablationDamageBefore, 0);
      assert.equal(resolution.ablationDamageAfter, 1);
      const fresh = defender.items.get(intimacy.id);
      assert.equal(fresh.system.ablationDamage, 1, "ablationDamage incremented to 1 on the item");
      assert.equal(fresh.system.strength, 3, "strength untouched while boxes are not full");
    });

    // Fails if: the Accept handler stops weakening the intimacy (strength - 1) and resetting
    // ablationDamage to 0 when the conviction boxes fill (classic mode).
    it("[SOCIAL-ATTACK-12] ablationDamage fills and intimacy weakens (classic: strength -1, ablation resets)", async function () {
      this.timeout(15000);
      await useIntensitySetting(false);
      const { attacker, defender } = await setupSocialFixture();
      await defender.update({
        "system.virtues.conviction.value":   2,
        "system.virtues.conviction.current": 2
      });
      const intimacy = await addIntimacy(defender, {
        name: "Test Tie", positive: false, strength: 3, ablationDamage: 1
      });

      const resolution = await acceptErode(attacker, defender, intimacy);

      assert.equal(resolution.outcome, "accepted-eroded", "boxes full: intimacy weakened");
      assert.equal(resolution.erodedIntimacyStrengthBefore, 3);
      assert.equal(resolution.erodedIntimacyStrengthAfter, 2);
      const weakened = defender.items.get(intimacy.id);
      assert.ok(weakened, "intimacy still exists");
      assert.equal(weakened.system.strength, 2, "strength 3 -> 2");
      assert.equal(weakened.system.ablationDamage, 0, "ablationDamage reset");
    });

    // Fails if: with intensity mode on, the Accept handler stops downgrading the intensity one
    // step (defining -> major) and resetting ablationDamage when the conviction boxes fill.
    it("[SOCIAL-ATTACK-13] ablationDamage fills and intensity downgrades (defining → major, ablation resets)", async function () {
      this.timeout(15000);
      await useIntensitySetting(true);
      const { attacker, defender } = await setupSocialFixture();
      await defender.update({
        "system.virtues.conviction.value":   1,
        "system.virtues.conviction.current": 1
      });
      const intimacy = await addIntimacy(defender, {
        name: "Test Principle", positive: false, intensity: "defining", ablationDamage: 0
      });

      const resolution = await acceptErode(attacker, defender, intimacy);

      assert.equal(resolution.outcome, "accepted-eroded");
      assert.equal(resolution.erodedIntimacyStrengthBefore, "defining");
      assert.equal(resolution.erodedIntimacyStrengthAfter, "major");
      const downgraded = defender.items.get(intimacy.id);
      assert.ok(downgraded, "intimacy still exists");
      assert.equal(downgraded.system.intensity, "major", "defining downgraded to major");
      assert.equal(downgraded.system.ablationDamage, 0, "ablationDamage reset");
    });

    it("[SOCIAL-ATTACK-14] clearIntimacyAblation resets all ablationDamage on the actor's intimacies", async function () {
      this.timeout(8000);
      const { defender } = await setupSocialFixture();
      const int1 = await addIntimacy(defender, { name: "Tie 1", positive: false, ablationDamage: 2 });
      const int2 = await addIntimacy(defender, { name: "Tie 2", positive: true,  ablationDamage: 1 });

      const { clearIntimacyAblation } = await import("../../../module/ui/social-scene.mjs");
      await clearIntimacyAblation(defender);

      const cleared = await waitFor(
        () => {
          const f1 = defender.items.get(int1.id);
          const f2 = defender.items.get(int2.id);
          return (f1?.system?.ablationDamage ?? 99) === 0 &&
                 (f2?.system?.ablationDamage ?? 99) === 0;
        },
        { timeout: 3000, interval: 50 }
      );
      assert.ok(cleared, "all ablation damage cleared to 0");
    });

    it("[SOCIAL-ATTACK-15] ledger carries targetedIntimacyId for erode intent", async function () {
      this.timeout(8000);
      const { attacker, defender } = await setupSocialFixture();
      const intimacy = await addIntimacy(defender, { name: "Test Tie", positive: false });

      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      const message = await ExaltedRoll.rollSocialAttack(attacker, {
        defender,
        attribute: "charisma",
        ability:   "presence",
        intent:    "erode",
        subject:   "Test Tie",
        claims:    { opposingIntimacyId: intimacy.id }
      });
      assert.ok(message, "message created");
      const ledger = message.flags?.exalted2e?.socialAttack;
      assert.equal(ledger.targetedIntimacyId, intimacy.id, "targetedIntimacyId matches intimacy");
    });

    it("[SOCIAL-ATTACK-16] non-erode intent has targetedIntimacyId null", async function () {
      this.timeout(8000);
      const { attacker, defender } = await setupSocialFixture();
      const intimacy = await addIntimacy(defender, { name: "Test Tie", positive: true });

      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      const message = await ExaltedRoll.rollSocialAttack(attacker, {
        defender,
        attribute: "charisma",
        ability:   "presence",
        intent:    "build",
        subject:   "Test Tie",
        claims:    { supportingIntimacyId: intimacy.id }
      });
      const ledger = message.flags?.exalted2e?.socialAttack;
      assert.equal(ledger.targetedIntimacyId, null, "non-erode targetedIntimacyId is null");
    });

    it("[SOCIAL-ATTACK-17] socialBonus.poolDice adds to attacker pool recorded in ledger", async function () {
      this.timeout(10000);
      const { attacker, defender } = await setupSocialFixture();

      const charm = await createTempCharm(attacker, {
        charmType: "supplemental",
        ability:   "presence",
        duration:  "instant",
        cost:      {}
      });
      await charm.update({
        "system.socialBonus.enabled":  true,
        "system.socialBonus.poolDice": "2"
      });

      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      const message = await ExaltedRoll.rollSocialAttack(attacker, {
        defender,
        attribute: "charisma",
        ability:   "presence",
        intent:    "build",
        subject:   "Test Social Bonus",
        claims:    {},
        charmIds:  [charm.id]
      });

      assert.ok(message, "rollSocialAttack returned a ChatMessage");
      const ledger = message.flags?.exalted2e?.socialAttack;
      assert.equal(ledger.charmPoolDice, 2,
        "charmPoolDice in ledger equals the poolDice value");
      assert.equal(ledger.pool, ledger.attributeValue + ledger.abilityValue + 2,
        "pool includes charmPoolDice — not just stored, but wired into finalPool");
    });

  });
}
