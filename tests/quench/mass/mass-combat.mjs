import { assertTestWorld } from "../_helpers/world.mjs";
import { rollMassCombatAttack } from "../../../module/rolls/mass-combat-roll.mjs";
import { ExaltedRoll } from "../../../module/rolls/exalted-roll.mjs";
import { rollRally, checkAndDisband, rollExhaustion, performSignalUnits, rollCharge, rollTurnUnit, rollSplitUnit } from "../../../module/rolls/unit-action-roll.mjs";
import { computeSecondWindEndurance } from "../../../module/rolls/mass-combat-math.mjs";
import { waitFor } from "../_helpers/wait.mjs";
import { getTestScene } from "../_helpers/world.mjs";
import { placeToken } from "../_helpers/scenes.mjs";
import { startTempCombat } from "../_helpers/combat.mjs";

/**
 * Pin every ExaltedRoll#evaluate to a queued success count, in call order
 * (extra calls get 0). rollMassCombatAttack evaluates: attack, damage, endurance,
 * then (only when magnitude is lost) rout. Returns a restore function; call it
 * in a finally block.
 */
function stubEvaluateSuccesses(queue) {
  const orig = ExaltedRoll.prototype.evaluate;
  ExaltedRoll.prototype.evaluate = async function () {
    this.successes = queue.length ? queue.shift() : 0;
    this.diceDetails = [];
    this.botch = false;
    return this;
  };
  return () => { ExaltedRoll.prototype.evaluate = orig; };
}

/** Chat messages created after `beforeIds` (a Set of ids) was snapshotted. */
function newMessagesSince(beforeIds) {
  return game.messages.filter(m => !beforeIds.has(m.id));
}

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

    // Fails if: rollMassCombatAttack lets magAfterRout exceed magBefore in the ledger it posts.
    it("[MASS-COMBAT-02] defender magnitude is ≤ initial value after engagement", async () => {
      // Own state: roll an attack here instead of reading the message left by -01.
      const beforeIds = new Set(game.messages.map(m => m.id));
      await rollMassCombatAttack(attackerActor, { explicitTargetActor: defenderActor });
      const lastMsg = newMessagesSince(beforeIds).find(m => m.flags?.exalted2e?.massCombatAttack);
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

  // MASS-COMBAT-03 removed: it never ran (read an undefined global). computeEffectiveCCR is
  // covered by tests/rolls/mass-combat-math.test.mjs (Vitest). Batch kept for index.mjs.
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
    // Fails if: rollMassCombatAttack stops applying net damage to the defender's health track,
    // or a health-track wrap stops costing exactly one magnitude (or raises magnitude).
    it("[MASS-COMBAT-04] magnitude does not increase after receiving damage", async () => {
      const attacker = await Actor.create({
        name: "Health Cycling Attacker",
        type: "unit",
        system: { magnitude: { value: 4, max: 4 }, drill: 1, endurance: 2, morale: 3 }
      });
      const beforeIds = new Set(game.messages.map(m => m.id));
      let restore;
      try {
        await unitActor.update({
          "system.magnitude.value": 4, "system.magnitude.max": 4,
          "system.health.value": 12, "system.health.max": 12,
          "system.formation": "close"
        });
        const magBefore = unitActor.system.magnitude.value;

        // Hit (10 successes), 6 raw damage, 0 endurance: no wrap, magnitude untouched.
        restore = stubEvaluateSuccesses([10, 6, 0]);
        await rollMassCombatAttack(attacker, { explicitTargetActor: unitActor });
        restore(); restore = null;
        assert.equal(game.actors.get(unitActor.id).system.health.value, 6, "6 damage leaves 6 of 12 health");
        assert.equal(game.actors.get(unitActor.id).system.magnitude.value, magBefore,
          "magnitude unchanged when the health track does not wrap");

        // 12 more damage wraps the track once; stubbed rout (99) holds, so exactly one magnitude is lost.
        restore = stubEvaluateSuccesses([10, 12, 0, 99]);
        await rollMassCombatAttack(attacker, { explicitTargetActor: unitActor });
        restore(); restore = null;
        const after = game.actors.get(unitActor.id).system;
        assert.equal(after.magnitude.value, magBefore - 1, "a health-track wrap costs exactly one magnitude");
        assert.ok(after.magnitude.value <= magBefore, "magnitude never rises after damage");
        assert.equal(after.health.value, 6, "wrapped track restarts at max minus the remaining damage");
      } finally {
        restore?.();
        await ChatMessage.deleteDocuments(newMessagesSince(beforeIds).map(m => m.id));
        await attacker.delete();
      }
    });
  });
}

export function registerMassCombatJoinWar(context) {
  const { describe, it, assert } = context;

  describe("Join War Dialog smoke", () => {
    // Fails if: createCombatant stops opening the Join War dialog for a unit combatant, the
    // dialog stops rendering, cancel stops resolving null / closing, or confirm stops saving the
    // manual tick as joinBattleSuccesses and resolving it.
    //
    // The createCombatant hook (hooks/combat-flow.mjs) opens this dialog BY ITSELF for every unit
    // combatant, and the dialog has a fixed id: a second dialog opened by the test would clash
    // with it (Foundry skips a render when another dialog with the same id is still rendering).
    // So this test uses the dialog the hook opens, and only calls prompt() itself once that one
    // is closed.
    it("[MASS-COMBAT-05] adding a unit combatant opens the Join War dialog; cancel resolves null, confirm saves the tick", async function () {
      this.timeout(40000);   // the first run after a reload also loads templates
      const { JoinWarDialog } = await import("/systems/exalted2e/module/apps/join-war-dialog.mjs");
      assert.ok(typeof JoinWarDialog === "function", "JoinWarDialog should be a class");

      const DIALOG_ID = "ex2e-join-war-dialog";
      // Record every dialog that renders and every prompt() call (with its promise), so the
      // test clicks the exact dialog and awaits the exact promise of the call it is checking.
      const dialogs = [];
      const prompts = [];
      const originalRender = JoinWarDialog.prototype.render;
      const originalPrompt = JoinWarDialog.prompt;
      JoinWarDialog.prototype.render = function (...args) {
        if (!dialogs.includes(this)) dialogs.push(this);
        return originalRender.apply(this, args);
      };
      JoinWarDialog.prompt = function (...args) {
        const promise = originalPrompt.apply(this, args);
        prompts.push(promise);
        return promise;
      };

      const describeDialog = (d) => d
        ? `state=${d.state} rendered=${d.rendered} hasElement=${!!d.element} dialogs=${dialogs.length} prompts=${prompts.length}`
        : `no dialog yet (dialogs=${dialogs.length} prompts=${prompts.length})`;
      const until = async (label, predicate, ms = 15000) => {
        try { return await waitFor(predicate, { timeoutMs: ms }); }
        catch (_e) { throw new Error(`${label}: not true within ${ms}ms; ${describeDialog(dialogs.at(-1))}`); }
      };
      // The timer is cleared when the promise settles: a timer left running would reject
      // later with nobody listening, and Mocha would blame this test.
      const within = (promise, label, ms = 15000) => {
        let timer;
        const stalled = new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(`stalled at: ${label}; ${describeDialog(dialogs.at(-1))}`)), ms);
        });
        return Promise.race([promise, stalled]).finally(() => clearTimeout(timer));
      };
      const rendered = async (dialog) => {
        await until("dialog rendered with its manual tick input", () => dialog.rendered && dialog.element?.querySelector("input[name='manualTick']"));
        return dialog;
      };

      let unit, combat;
      try {
        // Nothing may be open before the test starts.
        await foundry.applications.instances.get(DIALOG_ID)?.close();
        await until("older dialog closed at the start", () => !foundry.applications.instances.get(DIALOG_ID));

        unit = await Actor.create({
          name: "JoinWar Test Unit", type: "unit",
          system: { magnitude: { value: 3, max: 3 }, drill: 1, endurance: 2, morale: 3 }
        });
        combat = await Combat.create({ scene: null });

        // Adding the unit opens the dialog by itself (createCombatant hook).
        const [combatant] = await combat.createEmbeddedDocuments("Combatant", [{ actorId: unit.id, hidden: false }]);
        await until("the createCombatant hook opened a Join War prompt", () => prompts.length === 1 && dialogs.length >= 1);
        let dialog = await rendered(dialogs.at(-1));
        assert.strictEqual(dialog._combatant.id, combatant.id, "the dialog is for the unit combatant that was added");
        assert.include(dialog.element.textContent, unit.name, "dialog shows the unit name");

        // Cancel: resolves null, closes, records nothing.
        dialog.element.querySelector("[data-action='cancel']").click();
        assert.isNull(await within(prompts[0], "cancel did not resolve the prompt"), "cancel resolves null");
        await until("dialog closed after cancel", () => !foundry.applications.instances.get(DIALOG_ID));
        assert.isUndefined(combatant.getFlag("exalted2e", "joinBattleSuccesses"), "cancel records no successes");

        // Confirm with a manual tick: resolves that value and stores it on the combatant.
        // The first dialog is closed, so a prompt opened here has the id to itself.
        const confirmed = JoinWarDialog.prompt(combatant, combat);
        dialog = await rendered(dialogs.at(-1));
        assert.strictEqual(dialog._combatant.id, combatant.id, "the second dialog is for the same combatant");
        dialog.element.querySelector("input[name='manualTick']").value = "3";
        dialog.element.querySelector("[data-action='confirm']").click();
        assert.strictEqual(
          await within(confirmed, "confirm did not resolve the prompt (flag write or _recomputeTicks stalled)"),
          3, "confirm resolves the manual value"
        );
        assert.strictEqual(
          game.combats.get(combat.id).combatants.get(combatant.id).getFlag("exalted2e", "joinBattleSuccesses"),
          3, "joinBattleSuccesses stored on the combatant"
        );
        await until("dialog closed after confirm", () => !foundry.applications.instances.get(DIALOG_ID));
      } finally {
        JoinWarDialog.prototype.render = originalRender;
        JoinWarDialog.prompt = originalPrompt;
        await foundry.applications.instances.get(DIALOG_ID)?.close();
        await combat?.delete();
        await unit?.delete();
      }
    });
  });
}

export function registerMassCombatHesitation(context) {
  const { describe, it, assert, before, after } = context;

  // No shared Combat here: Foundry marks the FIRST combat of a scene active, and
  // game.combat returns the first active one, so an extra empty combat would hide
  // the combat each test starts with startTempCombat.
  let unitActor;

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
  });

  after(async () => {
    await unitActor?.delete();
  });

  describe("hesitation flag", () => {
    // Fails if: rollMassCombatAttack stops setting the hesitating flag / status on a defender
    // whose rout check fails (or sets it when the rout check holds).
    it("[MASS-COMBAT-06] can be set and read on a combatant", async () => {
      const attacker = await Actor.create({
        name: "Hesitation Attacker", type: "unit",
        system: { magnitude: { value: 4, max: 4 }, drill: 1, endurance: 2, morale: 3 }
      });
      const beforeIds = new Set(game.messages.map(m => m.id));
      let restore, live;
      try {
        // Defender wraps its health track (8 - 8 = 0): loses 1 magnitude, so a rout check is rolled.
        // Close formation makes the rout difficulty 1; stubbing 0 rout successes fails it.
        await unitActor.update({
          "system.magnitude.value": 6, "system.magnitude.max": 6,
          "system.health.value": 8, "system.health.max": 12,
          "system.formation": "close"
        });
        live = await startTempCombat([unitActor], { rollJoinBattle: false });
        if (!live.active) await live.activate();
        await waitFor(() => game.combat?.id === live.id);
        const liveCombatant = live.combatants.find(c => c.actorId === unitActor.id);
        assert.notOk(liveCombatant.flags?.exalted2e?.hesitating, "not hesitating before the attack");

        restore = stubEvaluateSuccesses([10, 8, 0, 0]); // attack, damage, endurance, rout
        await rollMassCombatAttack(attacker, { explicitTargetActor: unitActor });
        restore(); restore = null;

        const card = newMessagesSince(beforeIds).find(m => m.flags?.exalted2e?.massCombatAttack);
        assert.strictEqual(card?.flags.exalted2e.massCombatAttack.hesitating, true, "ledger records hesitation");
        const fresh = game.combat.combatants.get(liveCombatant.id);
        assert.strictEqual(fresh.flags?.exalted2e?.hesitating, true, "hesitating flag set on the defender's combatant");
        assert.isTrue(game.actors.get(unitActor.id).statuses.has("unit-hesitating"), "unit-hesitating status applied");
      } finally {
        restore?.();
        await unitActor.toggleStatusEffect("unit-hesitating", { active: false });
        await live?.delete();
        await ChatMessage.deleteDocuments(newMessagesSince(beforeIds).map(m => m.id));
        await attacker.delete();
      }
    });

    // Fails if: a successful rollRally stops clearing the hesitating flag (hesitationCleared)
    // or the unit-hesitating status.
    it("[MASS-COMBAT-07] can be cleared from a combatant", async () => {
      const beforeIds = new Set(game.messages.map(m => m.id));
      let live;
      try {
        live = await startTempCombat([unitActor], { rollJoinBattle: false });
        if (!live.active) await live.activate();
        await waitFor(() => game.combat?.id === live.id);
        const liveCombatant = live.combatants.find(c => c.actorId === unitActor.id);
        await liveCombatant.setFlag("exalted2e", "hesitating", true); // precondition only
        await unitActor.toggleStatusEffect("unit-hesitating", { active: true });
        assert.strictEqual(game.combat.combatants.get(liveCombatant.id).flags?.exalted2e?.hesitating, true, "precondition: hesitating");

        const state = await rollRally(unitActor, {
          subEffect: "second-wind", pool: 7, successes: 3, diceDetails: [], success: true, diff: 1
        });

        assert.isTrue(state.hesitationCleared, "rally reports the hesitation cleared");
        assert.notOk(game.combat.combatants.get(liveCombatant.id).flags?.exalted2e?.hesitating, "hesitating flag removed");
        assert.isFalse(game.actors.get(unitActor.id).statuses.has("unit-hesitating"), "unit-hesitating status removed");
      } finally {
        await unitActor.toggleStatusEffect("unit-hesitating", { active: false });
        await live?.delete();
        await ChatMessage.deleteDocuments(newMessagesSince(beforeIds).map(m => m.id));
      }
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
    // Fails if: the updateActor hook (actor-lifecycle.mjs) stops syncing the unit-engaged
    // status effect with system.engaged for a unit that has a token on the scene.
    it("[MASS-COMBAT-22] toggling engaged on and off does not throw", async () => {
      const tokenDoc = await placeToken(unitActor, getTestScene(), { x: 0, y: 0 });
      try {
        const engaged = () => game.actors.get(unitActor.id).statuses.has("unit-engaged");
        await unitActor.update({ "system.engaged": false });
        await unitActor.update({ "system.engaged": true });
        await waitFor(engaged);
        assert.isTrue(engaged(), "unit-engaged status applied when engaged becomes true");
        await unitActor.update({ "system.engaged": false });
        await waitFor(() => !engaged());
        assert.isFalse(engaged(), "unit-engaged status removed when engaged becomes false");
        assert.equal(game.actors.get(unitActor.id).system.engaged, false, "engaged is false");
      } finally {
        await tokenDoc.delete();
      }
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
    // Fails if: rollCharge stops rendering the unit's name, pool, successes/difficulty and the
    // endurance spend into the posted card, or stops charging the endurance on success.
    it("[MASS-COMBAT-27] posts a chat card without error", async () => {
      await unitActor.update({
        "system.commanderActorId": commanderActor.id, "system.armorFatigue": 0, "system.endurance": 3
      });
      const fresh = game.actors.get(unitActor.id);
      const beforeIds = new Set(game.messages.map(m => m.id));
      const restore = stubEvaluateSuccesses([20]);
      try {
        const state = await rollCharge(fresh);
        const cards = newMessagesSince(beforeIds);
        assert.equal(cards.length, 1, "exactly one charge card posted");
        const html = cards[0].content;
        assert.isTrue(state.success, "20 stubbed successes beat the charge difficulty");
        assert.include(html, unitActor.name, "card names the charging unit");
        assert.include(html, `${game.i18n.localize("EX2E.Pool")}: 10`, "card shows pool 10 (commander Cha 5 + War 5)");
        assert.include(html, `${game.i18n.localize("EX2E.Successes")}: 20`, "card shows the successes");
        assert.include(html, `${game.i18n.localize("EX2E.Difficulty")}: ${state.difficulty}`, "card shows the difficulty");
        assert.include(html, "3 → 2", "card shows the endurance spend");
        assert.equal(game.actors.get(unitActor.id).system.endurance, 2, "endurance charged on success");
      } finally {
        restore();
        await ChatMessage.deleteDocuments(newMessagesSince(beforeIds).map(m => m.id));
        await unitActor.update({ "system.endurance": 3 });
      }
    });
  });

  describe("rollExhaustion with charged=true does not throw", () => {
    // Fails if: rollExhaustion stops adding +1 difficulty for a charged unit, or stops posting
    // the result into the card.
    it("[MASS-COMBAT-28] completes without error when no active combat", async () => {
      await unitActor.update({
        "system.commanderActorId": commanderActor.id, "system.armorFatigue": 0,
        "system.endurance": 3, "system.engaged": false
      });
      const fresh = game.actors.get(unitActor.id);
      const beforeIds = new Set(game.messages.map(m => m.id));
      const restore = stubEvaluateSuccesses([20]);
      try {
        const result = await rollExhaustion(fresh, { charged: true });
        // armorFatigue 0 -> base 1; morale 2 -> no reduction; not engaged; charged -> +1.
        assert.equal(result.difficulty, 2, "charged exhaustion difficulty is 2");
        assert.isTrue(result.success, "20 stubbed successes pass");
        assert.equal(result.enduranceAfter, 3, "endurance unchanged on success");
        const cards = newMessagesSince(beforeIds);
        assert.equal(cards.length, 1, "one exhaustion card posted");
        assert.include(cards[0].content, unitActor.name, "card names the unit");
        assert.include(cards[0].content, `${game.i18n.localize("EX2E.Difficulty")}: 2`, "card shows difficulty 2");
      } finally {
        restore();
        await ChatMessage.deleteDocuments(newMessagesSince(beforeIds).map(m => m.id));
      }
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
