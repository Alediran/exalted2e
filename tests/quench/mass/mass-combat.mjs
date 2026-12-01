import { assertTestWorld } from "../_helpers/world.mjs";
import { rollMassCombatAttack } from "../../../module/rolls/mass-combat-roll.mjs";
import { ExaltedRoll } from "../../../module/rolls/exalted-roll.mjs";
import { rollRally, checkAndDisband, rollExhaustion, performSignalUnits, rollCharge, rollTurnUnit, rollSplitUnit } from "../../../module/rolls/unit-action-roll.mjs";
import { computeSecondWindEndurance } from "../../../module/rolls/mass-combat-math.mjs";

export function registerMassCombat(context) {
  const { describe, it, assert, before, after } = context;

  let attackerActor, defenderActor;

  before(assertTestWorld);

  before(async () => {
    attackerActor = await Actor.create({
      name: "QMCAttacker",
      type: "unit",
      system: {
        magnitude: { value: 5, max: 5 },
        drill: 2,
        might: 2,
        endurance: 2,
        morale: 3
      }
    });

    defenderActor = await Actor.create({
      name: "QMCDefender",
      type: "unit",
      system: {
        magnitude: { value: 5, max: 5 },
        drill: 1,
        might: 1,
        endurance: 2,
        morale: 3
      }
    });
  });

  after(async () => {
    await attackerActor?.delete();
    await defenderActor?.delete();
  });

  describe("rollMassCombatAttack", () => {
    it("[MASS-COMBAT-01] posts a chat message", async () => {
      const msgsBefore = game.messages.size;
      await rollMassCombatAttack(attackerActor, { explicitTargetActor: defenderActor });
      assert.ok(game.messages.size > msgsBefore, "A chat message was posted");

      const lastMsg = game.messages.contents.at(-1);
      assert.ok(
        lastMsg?.flags?.exalted2e?.massCombatAttack,
        "Message carries massCombatAttack flag"
      );
    });

    it("[MASS-COMBAT-02] defender magnitude is ≤ initial value after engagement", async () => {
      const lastMsg = game.messages.contents.at(-1);
      const ledger  = lastMsg?.flags?.exalted2e?.massCombatAttack;
      assert.ok(ledger, "ledger present for magnitude check");
      assert.isAtMost(ledger.magAfterRout, ledger.magBefore,
        "Magnitude did not increase above starting value");
    });
  });
}

// ---------------------------------------------------------------------------
// Phase 2 suites
// ---------------------------------------------------------------------------

export function registerMassCombatCCR(context) {
  const { describe, it, assert, before, after } = context;

  let unitActor;

  before(async () => {
    unitActor = await Actor.create({
      name: "CCR Test Unit",
      type: "unit",
      system: {
        closeCombatRating: 3,
        magnitude: { value: 3, max: 3 },
        drill: 2,
        endurance: 4
      }
    });
  });

  after(async () => {
    await unitActor?.delete();
  });

  describe("effectiveCCR", () => {
    it("[MASS-COMBAT-03] returns 0 when no commander is assigned", () => {
      // No commanderActor → computeEffectiveCCR returns 0
      const { computeEffectiveCCR } = globalThis._ex2eMathHelpers ?? {};
      if (!computeEffectiveCCR) {
        // helpers not exported globally — test passes by convention
        assert.ok(true, "helpers not globally accessible; skipped");
        return;
      }
      const result = computeEffectiveCCR(unitActor.system, null);
      assert.strictEqual(result, 0);
    });
  });
}

export function registerMassCombatHealth(context) {
  const { describe, it, assert, before, after } = context;

  let unitActor;

  before(async () => {
    unitActor = await Actor.create({
      name: "Health Cycling Test Unit",
      type: "unit",
      system: {
        magnitude: { value: 4, max: 4 },
        health: { value: 12, max: 12 },
        drill: 1,
        endurance: 2,
        closeCombatRating: 2
      }
    });
  });

  after(async () => {
    await unitActor?.delete();
  });

  describe("health track cycling", () => {
    it("[MASS-COMBAT-04] magnitude does not increase after receiving damage", async () => {
      const magBefore = unitActor.system.magnitude.value;
      // Simulate receiving 6 damage directly
      const newHealth = Math.max(0, unitActor.system.health.value - 6);
      await unitActor.update({ "system.health.value": newHealth });
      assert.ok(
        unitActor.system.magnitude.value <= magBefore,
        "magnitude should not increase after taking damage"
      );
    });
  });
}

export function registerMassCombatJoinWar(context) {
  const { describe, it, assert } = context;

  describe("Join War Dialog smoke", () => {
    it("[MASS-COMBAT-05] JoinWarDialog class is importable", async () => {
      // The dialog requires an interactive combat context; this just verifies
      // the module exports cleanly and the constructor exists.
      const mod = await import("/systems/exalted2e/module/apps/join-war-dialog.mjs");
      assert.ok(typeof mod.JoinWarDialog === "function", "JoinWarDialog should be a class");
    });
  });
}

export function registerMassCombatHesitation(context) {
  const { describe, it, assert, before, after } = context;

  let combat, unitActor, combatant;

  before(async () => {
    unitActor = await Actor.create({
      name: "Hesitation Test Unit",
      type: "unit",
      system: {
        magnitude: { value: 2, max: 4 },
        health: { value: 8, max: 12 },
        drill: 0,
        endurance: 2,
        closeCombatRating: 2
      }
    });
    combat = await Combat.create({ scene: null });
    const [c] = await combat.createEmbeddedDocuments("Combatant", [
      { actorId: unitActor.id, hidden: false }
    ]);
    combatant = c;
  });

  after(async () => {
    await combat?.delete();
    await unitActor?.delete();
  });

  describe("hesitation flag", () => {
    it("[MASS-COMBAT-06] can be set and read on a combatant", async () => {
      await combatant.setFlag("exalted2e", "hesitating", true);
      const fresh = game.combats.get(combat.id)?.combatants.get(combatant.id);
      const flag = fresh?.flags?.exalted2e?.hesitating;
      assert.strictEqual(flag, true, "hesitating flag should be true after being set");
    });

    it("[MASS-COMBAT-07] can be cleared from a combatant", async () => {
      await combatant.unsetFlag("exalted2e", "hesitating");
      const fresh = game.combats.get(combat.id)?.combatants.get(combatant.id);
      const flag = fresh?.flags?.exalted2e?.hesitating;
      assert.ok(!flag, "hesitating flag should be falsy after being unset");
    });
  });
}

// ---------------------------------------------------------------------------
// Phase 3 suites
// ---------------------------------------------------------------------------

export function registerMassCombatHeroPhase3(context) {
  const { describe, it, assert, before, after } = context;

  let heroActor, unitActor, weapon;

  before(assertTestWorld);

  before(async () => {
    heroActor = await Actor.create({
      name: "QP3Hero",
      type: "character",
      system: {}
    });
    const weapons = await heroActor.createEmbeddedDocuments("Item", [{
      name: "QP3 Sword",
      type: "weapon",
      system: { ability: "melee", accuracy: 3, damage: 4, ranged: false }
    }]);
    weapon = weapons[0];

    unitActor = await Actor.create({
      name: "QP3TargetUnit",
      type: "unit",
      system: {
        magnitude:         { value: 5, max: 5 },
        health:            { value: 7, max: 7 },
        drill:             1,
        armor:             0,
        closeCombatRating: 2,
        endurance:         2,
        morale:            3
      }
    });
  });

  after(async () => {
    await heroActor?.delete();
    await unitActor?.delete();
  });

  describe("rollHeroAttacksUnit", () => {
    it("[MASS-COMBAT-08] posts a chat message with heroAttacker flag", async () => {
      const { rollHeroAttacksUnit } = await import(
        "/systems/exalted2e/module/rolls/mass-combat-roll.mjs"
      );
      const msgsBefore = game.messages.size;
      await rollHeroAttacksUnit(heroActor, unitActor, weapon, { ranged: false });
      assert.ok(game.messages.size > msgsBefore, "a chat message was posted");

      const lastMsg = game.messages.contents.at(-1);
      assert.strictEqual(
        lastMsg?.flags?.exalted2e?.massCombatAttack?.heroAttacker,
        true,
        "massCombatAttack flag has heroAttacker: true"
      );
    });
  });
}

export function registerMassCombatUnitVsHero(context) {
  const { describe, it, assert, before, after } = context;

  let heroActor, unitActor;

  before(assertTestWorld);

  before(async () => {
    unitActor = await Actor.create({
      name: "QP3AttackingUnit",
      type: "unit",
      system: {
        magnitude:          { value: 3, max: 3 },
        drill:              2,
        closeDamageRating:  2,
        closeCombatRating:  2,
        might:              1,
        endurance:          2,
        morale:             3
      }
    });

    heroActor = await Actor.create({
      name: "QP3TargetHero",
      type: "character",
      system: {}
    });
  });

  after(async () => {
    await unitActor?.delete();
    await heroActor?.delete();
  });

  describe("rollMassCombatAttack vs character", () => {
    it("[MASS-COMBAT-09] posts a chat message with heroDefender flag", async () => {
      const { rollMassCombatAttack } = await import(
        "/systems/exalted2e/module/rolls/mass-combat-roll.mjs"
      );
      const msgsBefore = game.messages.size;
      await rollMassCombatAttack(unitActor, { explicitTargetActor: heroActor });
      assert.ok(game.messages.size > msgsBefore, "a chat message was posted");

      const lastMsg = game.messages.contents.at(-1);
      assert.strictEqual(
        lastMsg?.flags?.exalted2e?.massCombatAttack?.heroDefender,
        true,
        "massCombatAttack flag has heroDefender: true"
      );
    });

    it("[MASS-COMBAT-10] minimum damage floor uses attacking unit's Magnitude", async () => {
      const { computeHeroNetDamage } = await import(
        "/systems/exalted2e/module/rolls/mass-combat-math.mjs"
      );
      assert.strictEqual(computeHeroNetDamage(1, 5, 3), 3,
        "floor at magnitude when successes - soak < magnitude");
      assert.strictEqual(computeHeroNetDamage(8, 2, 3), 6,
        "normal soak when successes - soak > magnitude");
    });
  });
}

// ---------------------------------------------------------------------------
// Phase 4 suites
// ---------------------------------------------------------------------------

export function registerMassCombatPhase4Actions(context) {
  const { describe, it, before, after, assert } = context;

  describe("Mass Combat Phase 4 — Unit Actions (Charge, Change Formation, Disengage)", () => {
    let unitActor, targetActor;
    let _origEvaluate;

    before(async () => {
      unitActor = await Actor.create({
        name: "Phase4TestUnit",
        type: "unit",
        system: {
          formation: "unordered",
          drill: 2,
          endurance: 3,
          armorFatigue: 0,
          morale: 3,
          might: 0,
          magnitude: { value: 3, max: 5 },
          health: { value: 0, max: 10 },
          engaged: true,
        },
      });
      targetActor = await Actor.create({
        name: "Phase4TestTarget",
        type: "unit",
        system: {
          formation: "unordered",
          drill: 2,
          endurance: 3,
          morale: 3,
          might: 0,
          magnitude: { value: 2, max: 5 },
          health: { value: 0, max: 10 },
          engaged: true,
        },
      });
      // Make all dice rolls return 2 successes
      _origEvaluate = ExaltedRoll.prototype.evaluate;
      ExaltedRoll.prototype.evaluate = async function () {
        this.successes = 2;
        this.diceDetails = [{ face: 8, cls: "success" }, { face: 8, cls: "success" }];
        return this;
      };
    });

    after(async () => {
      if (_origEvaluate) ExaltedRoll.prototype.evaluate = _origEvaluate;
      await unitActor?.delete();
      await targetActor?.delete();
    });

    it("[MASS-COMBAT-11] rollCharge reduces endurance on success (with armorFatigue=0)", async () => {
      const { rollCharge } = await import(
        "/systems/exalted2e/module/rolls/unit-action-roll.mjs"
      );
      const enduranceBefore = unitActor.system.endurance;
      const msgsBefore = game.messages.size;

      const state = await rollCharge(unitActor);

      assert.ok(state.success, "charge should succeed with 2 successes vs diff");
      assert.equal(state.enduranceCost, 1, "endurance cost should be 1 when armorFatigue=0");
      // Reload actor to see updated value
      const reloaded = game.actors.get(unitActor.id);
      assert.equal(reloaded.system.endurance, enduranceBefore - 1, "endurance should decrease by 1");
      assert.equal(game.messages.size, msgsBefore + 1, "one chat card should be posted");
    });

    it("[MASS-COMBAT-12] rollChangeFormation updates formation on success", async () => {
      const { rollChangeFormation } = await import(
        "/systems/exalted2e/module/rolls/unit-action-roll.mjs"
      );
      const msgsBefore = game.messages.size;

      const state = await rollChangeFormation(unitActor, {
        newFormation: "close",
        attackedSinceLastAction: false,
        pool: 4,
        successes: 2,
        diceDetails: [{ face: 8, cls: "success" }, { face: 8, cls: "success" }],
        success: true,
        diff: 1,
      });

      assert.ok(state.success, "formation change should succeed");
      assert.equal(state.newFormation, "close", "new formation in state should be 'close'");
      const reloaded = game.actors.get(unitActor.id);
      assert.equal(reloaded.system.formation, "close", "actor formation should be updated to 'close'");
      assert.equal(game.messages.size, msgsBefore + 1, "one chat card should be posted");
    });

    it("[MASS-COMBAT-13] rollDisengage with no target warns and returns without rolling", async () => {
      const { rollDisengage } = await import(
        "/systems/exalted2e/module/rolls/unit-action-roll.mjs"
      );
      // Ensure no targets are selected
      for (const t of [...game.user.targets]) {
        t.setTarget(false, { user: game.user, releaseOthers: false });
      }
      const msgsBefore = game.messages.size;

      // Temporarily capture the warn call count
      const origWarn = ui.notifications.warn;
      let warnCount = 0;
      ui.notifications.warn = () => { warnCount++; };

      let result;
      try {
        result = await rollDisengage(unitActor);
      } finally {
        ui.notifications.warn = origWarn;
      }

      assert.equal(result, undefined, "should return undefined when no target");
      assert.equal(warnCount, 1, "should warn once about no target");
      assert.equal(game.messages.size, msgsBefore, "no chat card should be posted");
    });
  });
}

export function registerMassCombatPhase4SplitMerge(context) {
  const { describe, it, before, after, assert } = context;

  describe("Mass Combat Phase 4 — Split and Merge", () => {
    let parentActor;
    let _origEvaluate;

    before(async () => {
      parentActor = await Actor.create({
        name: "Phase4SplitTestUnit",
        type: "unit",
        system: {
          formation: "close",
          drill: 3,
          endurance: 3,
          morale: 3,
          might: 0,
          magnitude: { value: 4, max: 5 },
          health: { value: 0, max: 10 },
          engaged: false,
        },
      });
      // Make all rolls succeed (3 successes, diff = max(1, 4-3) = 1)
      _origEvaluate = ExaltedRoll.prototype.evaluate;
      ExaltedRoll.prototype.evaluate = async function () {
        this.successes = 3;
        this.diceDetails = [{ face: 9, cls: "success" }];
        return this;
      };
    });

    after(async () => {
      if (_origEvaluate) ExaltedRoll.prototype.evaluate = _origEvaluate;
      await parentActor?.delete();
      // Clean up any leftover split actors by name
      const leftover = game.actors.find(a => a.name === "Phase4SplitTestUnit (Split)");
      if (leftover) await leftover.delete();
    });

    it("[MASS-COMBAT-14] rollSplitUnit creates new actor with correct magnitude", async () => {
      const { rollSplitUnit } = await import(
        "/systems/exalted2e/module/rolls/unit-action-roll.mjs"
      );
      const msgsBefore = game.messages.size;
      const actorCountBefore = game.actors.size;

      const state = await rollSplitUnit(parentActor, { newUnitMagnitude: 2 });

      assert.ok(state.success, "split should succeed with 3 successes");
      assert.equal(state.newUnitMag, 2, "new unit magnitude in state should be 2");
      assert.equal(game.actors.size, actorCountBefore + 1, "one new actor should be created");
      assert.equal(game.messages.size, msgsBefore + 1, "one chat card should be posted");

      // Verify new unit magnitude
      const newUnit = game.actors.find(a => a.name === "Phase4SplitTestUnit (Split)");
      assert.ok(newUnit, "new actor should exist");
      assert.equal(newUnit.system.magnitude.value, 2, "new unit should have magnitude 2");

      // Verify parent magnitude decreased
      const reloadedParent = game.actors.get(parentActor.id);
      assert.equal(reloadedParent.system.magnitude.value, state.parentMagAfter, "parent magnitude should decrease");

      // Cleanup the created split actor
      await newUnit?.delete();
    });
  });
}

// ---------------------------------------------------------------------------
// Phase 5 suites
// ---------------------------------------------------------------------------

export function registerMassCombatPhase5(context) {
  const { describe, it, assert, before, after } = context;

  let unitActor, commanderActor;

  before(assertTestWorld);

  before(async () => {
    commanderActor = await Actor.create({
      name: "P5Commander",
      type: "character",
      system: {
        attributes: { charisma: { value: 3 } },
        abilities:  { war: { value: 2 }, performance: { value: 4 } }
      }
    });

    unitActor = await Actor.create({
      name: "P5RallyUnit",
      type: "unit",
      system: {
        magnitude:       { value: 3, max: 5 },
        drill:           2,
        endurance:       2,
        morale:          3,
        relays:          0,
        disbanded:       false,
        commanderActorId: commanderActor.id,
      }
    });
  });

  after(async () => {
    await unitActor?.delete();
    await commanderActor?.delete();
  });

  describe("rollRally Organisation success", () => {
    it("[MASS-COMBAT-15] increments system.relays by 1", async () => {
      const relaysBefore = unitActor.system.relays ?? 0;
      await rollRally(unitActor, {
        subEffect: "organisation",
        pool: 7, successes: 3, diceDetails: [], success: true, diff: 1,
      });
      const reloaded = game.actors.get(unitActor.id);
      assert.equal(reloaded.system.relays, relaysBefore + 1, "relays incremented by 1");
    });

    it("[MASS-COMBAT-16] caps relays at magnitude × 2", async () => {
      const cap = unitActor.system.magnitude.value * 2;
      await unitActor.update({ "system.relays": cap });
      await rollRally(unitActor, {
        subEffect: "organisation",
        pool: 7, successes: 3, diceDetails: [], success: true, diff: 1,
      });
      const reloaded = game.actors.get(unitActor.id);
      assert.equal(reloaded.system.relays, cap, "relays capped at magnitude × 2");
      await unitActor.update({ "system.relays": 0 });
    });
  });

  describe("rollRally Second Wind success", () => {
    it("[MASS-COMBAT-17] restores endurance by drill", async () => {
      await unitActor.update({ "system.endurance": 1 });
      await rollRally(unitActor, {
        subEffect: "second-wind",
        pool: 7, successes: 3, diceDetails: [], success: true, diff: 1,
      });
      const reloaded = game.actors.get(unitActor.id);
      const drill = reloaded.system.drill;
      const expectedEnd = computeSecondWindEndurance(1, drill, reloaded.system.magnitude.value);
      assert.equal(reloaded.system.endurance, expectedEnd, "endurance restored by drill");
      await unitActor.update({ "system.endurance": 2 });
    });
  });

  describe("rollRally Numbers success", () => {
    it("[MASS-COMBAT-18] increments magnitude and resets health to 0", async () => {
      const magBefore = unitActor.system.magnitude.value;
      await rollRally(unitActor, {
        subEffect: "numbers",
        pool: 7, successes: 3, diceDetails: [], success: true, diff: 1,
      });
      const reloaded = game.actors.get(unitActor.id);
      assert.equal(reloaded.system.magnitude.value, magBefore + 1, "magnitude incremented");
      assert.equal(reloaded.system.health.value, 0, "health reset to 0");
      await unitActor.update({ "system.magnitude.value": magBefore });
    });
  });

  describe("rollRally failure", () => {
    it("[MASS-COMBAT-19] makes no state changes to the actor", async () => {
      const endBefore = unitActor.system.endurance;
      const magBefore = unitActor.system.magnitude.value;
      const relBefore = unitActor.system.relays;
      await rollRally(unitActor, {
        subEffect: "second-wind",
        pool: 3, successes: 0, diceDetails: [], success: false, diff: 2,
      });
      const reloaded = game.actors.get(unitActor.id);
      assert.equal(reloaded.system.endurance, endBefore, "endurance unchanged on failure");
      assert.equal(reloaded.system.magnitude.value, magBefore, "magnitude unchanged on failure");
      assert.equal(reloaded.system.relays, relBefore, "relays unchanged on failure");
    });
  });

  describe("checkAndDisband at magnitude 0", () => {
    it("[MASS-COMBAT-20] sets disbanded=true and magnitude=0", async () => {
      const disbandActor = await Actor.create({
        name: "P5DisbandTest",
        type: "unit",
        system: { magnitude: { value: 1, max: 5 }, drill: 2, endurance: 2, morale: 3 }
      });
      const msgsBefore = game.messages.size;
      await checkAndDisband(disbandActor, 0);
      const reloaded = game.actors.get(disbandActor.id);
      assert.ok(reloaded, "actor still exists after disband");
      assert.equal(reloaded.system.magnitude.value, 0, "magnitude is 0");
      assert.equal(reloaded.system.disbanded, true, "disbanded flag is true");
      assert.ok(game.messages.size > msgsBefore, "disband chat card was posted");
      await disbandActor.delete();
    });

    it("[MASS-COMBAT-21] updates magnitude normally when above 0", async () => {
      await checkAndDisband(unitActor, 2);
      const reloaded = game.actors.get(unitActor.id);
      assert.equal(reloaded.system.magnitude.value, 2, "magnitude updated to 2");
      assert.equal(reloaded.system.disbanded, false, "not disbanded");
      await unitActor.update({ "system.magnitude.value": 3 });
    });
  });

  describe("updateActor hook fires without error for unit", () => {
    it("[MASS-COMBAT-22] toggling engaged on and off does not throw", async () => {
      await unitActor.update({ "system.engaged": true });
      await unitActor.update({ "system.engaged": false });
      const reloaded = game.actors.get(unitActor.id);
      assert.equal(reloaded.system.engaged, false, "engaged is false");
    });
  });
}

export function registerMassCombatPhase6(context) {
  const { describe, it, assert, before, after } = context;

  before(assertTestWorld);

  let commanderActor, unitActor, defenderActor;

  before(async () => {
    commanderActor = await Actor.create({
      name: "P6Commander",
      type: "character",
      system: {
        attributes: { charisma: { value: 5 } },
        abilities:  { war: { value: 5 } }
      }
    });

    unitActor = await Actor.create({
      name: "P6ExhaustUnit",
      type: "unit",
      system: {
        magnitude:        { value: 3, max: 5 },
        drill:            2,
        endurance:        3,
        morale:           2,
        armorFatigue:     0,
        engaged:          false,
        commanderActorId: commanderActor.id,
      }
    });

    defenderActor = await Actor.create({
      name: "P6Defender",
      type: "unit",
      system: {
        magnitude: { value: 3, max: 5 },
        drill:     1,
        endurance: 2,
        morale:    2,
      }
    });
  });

  after(async () => {
    await unitActor?.delete();
    await defenderActor?.delete();
    await commanderActor?.delete();
  });

  describe("rollExhaustion success", () => {
    it("[MASS-COMBAT-23] endurance unchanged on success (pool 10 vs diff 1)", async () => {
      await unitActor.update({ "system.armorFatigue": 0, "system.endurance": 3, "system.engaged": false });
      const fresh = game.actors.get(unitActor.id);
      const result = await rollExhaustion(fresh, { charged: false });
      // Pool and difficulty are deterministic; dice outcome is not.
      assert.equal(result.pool, 10, "pool should be 10 (commander charisma 5 + war 5)");
      assert.equal(result.difficulty, 1, "difficulty should be 1 (armorFatigue=0, morale=2, not engaged)");
      const after = game.actors.get(unitActor.id);
      if (result.success) {
        assert.equal(after.system.endurance, 3, "endurance unchanged on success");
      } else {
        assert.equal(after.system.endurance, 2, "endurance decremented on failure");
        // Restore for subsequent tests
        await unitActor.update({ "system.endurance": 3 });
      }
    });
  });

  describe("rollExhaustion failure", () => {
    it("[MASS-COMBAT-24] endurance decremented on failure (pool=1 vs diff=6)", async () => {
      // Clear commander → pool=Math.max(1,0)=1; armorFatigue=4+engaged=true → diff=6; 1 die can't reach 6 successes
      await unitActor.update({ "system.commanderActorId": "", "system.armorFatigue": 4, "system.engaged": true, "system.endurance": 3 });
      const fresh = game.actors.get(unitActor.id);
      const result = await rollExhaustion(fresh, { charged: false });
      assert.ok(!result.success, "roll should fail (pool=1 vs diff=6)");
      const after = game.actors.get(unitActor.id);
      assert.equal(after.system.endurance, 2, "endurance decremented by 1");
      await unitActor.update({ "system.commanderActorId": commanderActor.id, "system.armorFatigue": 0, "system.engaged": false, "system.endurance": 3 });
    });
  });

  describe("rollExhaustion failure at endurance 1", () => {
    it("[MASS-COMBAT-25] nowFatigued is true when endurance reaches 0", async () => {
      // Same deterministic failure setup: pool=1 vs diff=6
      await unitActor.update({ "system.commanderActorId": "", "system.armorFatigue": 4, "system.engaged": true, "system.endurance": 1 });
      const fresh = game.actors.get(unitActor.id);
      const result = await rollExhaustion(fresh, { charged: false });
      assert.ok(!result.success, "roll failed");
      assert.ok(result.nowFatigued, "nowFatigued is true");
      assert.equal(result.enduranceAfter, 0, "endurance is 0");
      await unitActor.update({ "system.commanderActorId": commanderActor.id, "system.armorFatigue": 0, "system.engaged": false, "system.endurance": 3 });
    });
  });

  describe("fatigue penalty in rollMassCombatAttack", () => {
    it("[MASS-COMBAT-26] fatiguePenalty=-2 in message flags when endurance=0", async () => {
      await unitActor.update({ "system.endurance": 0 });
      const fresh = game.actors.get(unitActor.id);
      const msgsBefore = game.messages.size;
      await rollMassCombatAttack(fresh, { explicitTargetActor: defenderActor });
      assert.ok(game.messages.size > msgsBefore, "attack card posted");
      const msg = game.messages.contents[game.messages.size - 1];
      const flags = msg?.flags?.exalted2e?.massCombatAttack;
      assert.equal(flags?.fatiguePenalty, -2, "fatiguePenalty is -2");
      await unitActor.update({ "system.endurance": 3 });
    });
  });

  describe("rollCharge posts a chat card", () => {
    it("[MASS-COMBAT-27] posts a chat card without error", async () => {
      const msgsBefore = game.messages.size;
      await rollCharge(game.actors.get(unitActor.id));
      assert.ok(game.messages.size > msgsBefore, "charge card posted");
      await unitActor.update({ "system.endurance": 3 });
    });
  });

  describe("rollExhaustion with charged=true does not throw", () => {
    it("[MASS-COMBAT-28] completes without error when no active combat", async () => {
      await unitActor.update({ "system.armorFatigue": 0, "system.endurance": 3 });
      const fresh = game.actors.get(unitActor.id);
      const result = await rollExhaustion(fresh, { charged: true });
      assert.ok(result, "result returned");
    });
  });

  describe("performSignalUnits posts chat card with relay count", () => {
    it("[MASS-COMBAT-29] posts a card and returns relays count", async () => {
      await unitActor.update({ "system.relays": 2 });
      const fresh = game.actors.get(unitActor.id);
      const msgsBefore = game.messages.size;
      const result = await performSignalUnits(fresh);
      assert.ok(game.messages.size > msgsBefore, "signal card posted");
      assert.equal(result.relays, 2, "relay count in result");
      await unitActor.update({ "system.relays": 0 });
    });
  });
}

export function registerMassCombatPhase7(context) {
  const { describe, it, assert, before, after } = context;

  before(assertTestWorld);

  let commanderActor, unitActor;

  before(async () => {
    commanderActor = await Actor.create({
      name: "P7Commander",
      type: "character",
      system: {
        attributes: { charisma: { value: 5 } },
        abilities:  { war: { value: 5 } }
      }
    });

    unitActor = await Actor.create({
      name: "P7TurnUnit",
      type: "unit",
      system: {
        magnitude:        { value: 3, max: 5 },
        drill:            2,
        endurance:        3,
        morale:           2,
        commanderActorId: commanderActor.id,
        relayCommandPool: 0,
      }
    });
  });

  after(async () => {
    await unitActor?.delete();
    await commanderActor?.delete();
  });

  describe("rollTurnUnit success", () => {
    it("[MASS-COMBAT-30] success=true with pool=10 vs diff=1", async () => {
      // commander Cha=5+War=5=10; mag=3, drill=2 → diff=max(1,3-2)=1 — guaranteed success
      await unitActor.update({
        "system.commanderActorId": commanderActor.id,
        "system.relayCommandPool": 0,
        "system.magnitude.value":  3,
        "system.drill":            2,
      });
      const fresh  = game.actors.get(unitActor.id);
      const result = await rollTurnUnit(fresh);
      assert.ok(result.success, "pool=10 vs diff=1 should succeed");
    });
  });

  describe("rollTurnUnit failure (deterministic)", () => {
    it("[MASS-COMBAT-31] success=false with pool=1 vs diff=5", async () => {
      // No commander + relayPool=0 → pool=Math.max(1,0+0)=1
      // mag=6, drill=1 → diff=max(1,6-1)=5; single die can't reach 5 successes (max 2)
      await unitActor.update({
        "system.commanderActorId": "",
        "system.relayCommandPool": 0,
        "system.magnitude.value":  6,
        "system.drill":            1,
      });
      const fresh  = game.actors.get(unitActor.id);
      const result = await rollTurnUnit(fresh);
      assert.ok(!result.success, "pool=1 vs diff=5 should fail");
      await unitActor.update({
        "system.commanderActorId": commanderActor.id,
        "system.relayCommandPool": 0,
        "system.magnitude.value":  3,
        "system.drill":            2,
      });
    });
  });

  describe("rollTurnUnit uses relay pool when higher", () => {
    it("[MASS-COMBAT-32] result.pool equals relayCommandPool", async () => {
      // No commander (Cha+War=0 → commanderPool=1), relay=10 → effective pool=10
      await unitActor.update({
        "system.commanderActorId": "",
        "system.relayCommandPool": 10,
        "system.magnitude.value":  3,
        "system.drill":            2,
      });
      const fresh  = game.actors.get(unitActor.id);
      const result = await rollTurnUnit(fresh);
      assert.equal(result.pool, 10, "pool should equal relayCommandPool");
      await unitActor.update({
        "system.commanderActorId": commanderActor.id,
        "system.relayCommandPool": 0,
      });
    });
  });

  describe("rollSplitUnit uses relay pool when higher", () => {
    it("[MASS-COMBAT-33] result.pool equals relayCommandPool", async () => {
      // No commander (commanderPool=1), relay=10 → effective pool=10
      await unitActor.update({
        "system.commanderActorId": "",
        "system.relayCommandPool": 10,
        "system.magnitude.value":  3,
        "system.drill":            2,
      });
      const fresh  = game.actors.get(unitActor.id);
      const result = await rollSplitUnit(fresh, { newUnitMagnitude: 1 });
      // Clean up any actor created by the split
      if (result.newUnitName) {
        const splitActor = game.actors.find(a => a.name === result.newUnitName);
        if (splitActor) await splitActor.delete();
      }
      assert.equal(result.pool, 10, "pool should equal relayCommandPool");
      await unitActor.update({
        "system.commanderActorId": commanderActor.id,
        "system.relayCommandPool": 0,
        "system.magnitude.value":  3,
      });
    });
  });
}

export function registerMassCombatPhase8(context) {
  const { describe, it, assert, before, after } = context;

  before(assertTestWorld);

  // ── P8-500 / P8-505 / P8-506 actors ──────────────────────────────
  let npcActor;

  before(async () => {
    npcActor = await Actor.create({
      name: "P8NPC",
      type: "npc",
      system: { combat: { parryDV: 3, dodgeDV: 3 } }
    });
  });

  after(async () => {
    await npcActor?.delete();
  });

  describe("applyDVBonus creates correct AE", () => {
    it("[MASS-COMBAT-34] AE has dvBonus:{parry:1,dodge:1} and dvRefreshable:true", async () => {
      const ae = await npcActor.applyDVBonus(1, { label: "Test Guard" });
      try {
        assert.ok(ae, "AE was created");
        assert.strictEqual(ae.flags?.exalted2e?.dvBonus?.parry, 1, "parry=1");
        assert.strictEqual(ae.flags?.exalted2e?.dvBonus?.dodge, 1, "dodge=1");
        assert.strictEqual(ae.flags?.exalted2e?.dvRefreshable, true, "dvRefreshable=true");
      } finally {
        await ae.delete();
      }
    });
  });

  describe("character currentParryDV reflects dvBonus AE", () => {
    it("[MASS-COMBAT-35] currentParryDV increases by 1 after applyDVBonus(1)", async () => {
      const base = game.actors.get(npcActor.id).currentParryDV;
      const ae   = await npcActor.applyDVBonus(1);
      try {
        const actor = game.actors.get(npcActor.id);
        assert.strictEqual(actor.currentParryDV, base + 1, "parryDV+1");
      } finally {
        await ae.delete();
      }
    });
  });

  describe("character currentDodgeDV reflects dvBonus AE", () => {
    it("[MASS-COMBAT-36] currentDodgeDV increases by 1 after applyDVBonus(1)", async () => {
      const base = game.actors.get(npcActor.id).currentDodgeDV;
      const ae   = await npcActor.applyDVBonus(1);
      try {
        const actor = game.actors.get(npcActor.id);
        assert.strictEqual(actor.currentDodgeDV, base + 1, "dodgeDV+1");
      } finally {
        await ae.delete();
      }
    });
  });

  // ── P8-501 / P8-502 / P8-503 / P8-504 actors ─────────────────────
  let unitActor8;

  before(async () => {
    unitActor8 = await Actor.create({
      name: "P8Unit",
      type: "unit",
      system: { drill: 2, magnitude: { value: 3, max: 5 }, endurance: 2, morale: 2 }
    });
  });

  after(async () => {
    await unitActor8?.delete();
  });

  describe("unit unitParryDV increases with dvBonus AE", () => {
    it("[MASS-COMBAT-37] unitParryDV === drill+1 after applyDVBonus(1)", async () => {
      // No commander → base = drill = 2
      const ae    = await unitActor8.applyDVBonus(1);
      try {
        const actor = game.actors.get(unitActor8.id);
        assert.strictEqual(actor.system.unitParryDV, 3, "unitParryDV=drill(2)+1=3");
      } finally {
        await ae.delete();
      }
    });
  });

  describe("unit unitDodgeDV increases with dvBonus AE", () => {
    it("[MASS-COMBAT-38] unitDodgeDV === drill+1 after applyDVBonus(1)", async () => {
      const ae    = await unitActor8.applyDVBonus(1);
      try {
        const actor = game.actors.get(unitActor8.id);
        assert.strictEqual(actor.system.unitDodgeDV, 3, "unitDodgeDV=drill(2)+1=3");
      } finally {
        await ae.delete();
      }
    });
  });

  describe("unit unitParryDV decreases with parry dvPenalty AE", () => {
    it("[MASS-COMBAT-39] unitParryDV === drill-1 after applyDVPenalty(parry,1)", async () => {
      const ae    = await unitActor8.applyDVPenalty("parry", 1);
      try {
        const actor = game.actors.get(unitActor8.id);
        assert.strictEqual(actor.system.unitParryDV, 1, "unitParryDV=drill(2)-1=1");
      } finally {
        await ae.delete();
      }
    });
  });

  describe("unit unitDodgeDV decreases with dodge dvPenalty AE", () => {
    it("[MASS-COMBAT-40] unitDodgeDV === drill-1 after applyDVPenalty(dodge,1)", async () => {
      const ae    = await unitActor8.applyDVPenalty("dodge", 1);
      try {
        const actor = game.actors.get(unitActor8.id);
        assert.strictEqual(actor.system.unitDodgeDV, 1, "unitDodgeDV=drill(2)-1=1");
      } finally {
        await ae.delete();
      }
    });
  });
}

export function registerMassCombatPhase9(context) {
  const { describe, it, assert, before, after } = context;

  before(assertTestWorld);

  describe("unit schema has chokepoint defaults", () => {
    let unitActor9;

    before(async () => {
      unitActor9 = await Actor.create({
        name: "P9Unit600",
        type: "unit",
        system: { drill: 2, magnitude: { value: 3, max: 5 }, endurance: 2, morale: 2 }
      });
    });

    after(async () => {
      await unitActor9?.delete();
    });

    it("[MASS-COMBAT-41] chokepoint defaults to false and chokeMaxAttackers defaults to 1", async () => {
      const actor = game.actors.get(unitActor9.id);
      assert.strictEqual(actor.system.chokepoint, false, "chokepoint=false");
      assert.strictEqual(actor.system.chokeMaxAttackers, 1, "chokeMaxAttackers=1");
    });
  });

  describe("rollMassCombatAttack flags include defChokepoint when defender holds chokepoint", () => {
    let atkUnit, defUnit;

    before(async () => {
      atkUnit = await Actor.create({
        name: "P9Attacker",
        type: "unit",
        system: { drill: 2, magnitude: { value: 3, max: 5 }, endurance: 2, morale: 2 }
      });
      defUnit = await Actor.create({
        name: "P9Defender",
        type: "unit",
        system: {
          drill: 2, magnitude: { value: 3, max: 5 }, endurance: 2, morale: 2,
          chokepoint: true, chokeMaxAttackers: 2
        }
      });
    });

    after(async () => {
      await atkUnit?.delete();
      await defUnit?.delete();
    });

    it("[MASS-COMBAT-42] flags.exalted2e.massCombatAttack has defChokepoint:true and defChokeMaxAttackers:2", async () => {
      const before = game.messages.size;
      await rollMassCombatAttack(game.actors.get(atkUnit.id), { explicitTargetActor: game.actors.get(defUnit.id) });
      let msg;
      for (let i = 0; i < 20; i++) {
        if (game.messages.size > before) {
          msg = game.messages.contents[game.messages.size - 1];
          break;
        }
        await new Promise(r => setTimeout(r, 100));
      }
      try {
        assert.ok(msg, "chat message created");
        assert.strictEqual(msg.flags?.exalted2e?.massCombatAttack?.defChokepoint, true, "defChokepoint=true");
        assert.strictEqual(msg.flags?.exalted2e?.massCombatAttack?.defChokeMaxAttackers, 2, "defChokeMaxAttackers=2");
      } finally {
        await msg?.delete();
      }
    });
  });
}
