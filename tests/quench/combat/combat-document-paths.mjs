import { assertTestWorld, getTestScene } from "../_helpers/world.mjs";
import { sweep, register }                from "../_helpers/cleanup.mjs";
import { createTempCharacter }            from "../_helpers/actors.mjs";
import { placeToken }                     from "../_helpers/scenes.mjs";
import { startTempCombat, advanceToActor } from "../_helpers/combat.mjs";
import { waitFor }                        from "../_helpers/wait.mjs";

/** Attacker (acts first) and defender, both tokened, combat on the attacker's turn. */
async function setup() {
  const a = await createTempCharacter({ name: "Q-CD-A", dex: 4 });
  const d = await createTempCharacter({ name: "Q-CD-D", dex: 3 });
  const sc = getTestScene();
  await placeToken(a, sc, { x: 0, y: 0 });
  await placeToken(d, sc, { x: 100, y: 0 });
  const combat = await startTempCombat([a, d], { jbStubsByActorId: { [a.id]: 5, [d.id]: 0 } });
  await advanceToActor(combat, a);
  const cA = combat.combatants.find(c => c.actorId === a.id);
  const cD = combat.combatants.find(c => c.actorId === d.id);
  return { a, d, combat, cA, cD };
}

const flagsOf = (combat, c) => combat.combatants.get(c.id).flags?.exalted2e ?? {};

export function registerCombatDocumentPaths(context) {
  const { describe, it, before, afterEach, assert } = context;

  describe("ExaltedCombat document paths", function () {
    before(assertTestWorld);
    afterEach(sweep);

    // Fails if: committing a declared flurry stops recording a "flurry" committedAction with its speed / DV penalty, or stops clearing the flurry flag.
    it("[COMBAT-DOCPATHS-01] committing a flurry stamps committedAction and clears the flurry flag", async function () {
      const { combat, cA } = await setup();
      await cA.setFlag("exalted2e", "flurry", {
        actions: [{ actionKey: "attack" }, { actionKey: "attack" }], count: 2,
        dicePenalty: 1, speed: 5, dvPenalty: 2
      });
      await combat.advanceCurrentByTicks(5);
      const f = flagsOf(combat, cA);
      assert.equal(f.committedAction?.actionKey, "flurry");
      assert.equal(f.committedAction.speed, 5);
      assert.equal(f.committedAction.dvPenalty, 2);
      assert.equal(f.committedAction.abortable, false, "flurries are not abortable");
      assert.equal(f.flurry, undefined, "flurry declaration cleared");
      assert.equal(f.actedThisTick, true);
    });

    // Fails if: an action committed with no pending declaration stops dropping the previous committedAction.
    it("[COMBAT-DOCPATHS-02] committing with nothing declared removes a stale committedAction", async function () {
      const { combat, cA } = await setup();
      await cA.setFlag("exalted2e", "committedAction", { actionKey: "old", label: "Old", speed: 3, dvPenalty: 0, abortable: false, aborted: false });
      assert.ok(flagsOf(combat, cA).committedAction, "precondition: stale committedAction present");
      const tick = combat.currentTick;
      await combat.advanceCurrentByTicks(3);
      assert.equal(flagsOf(combat, cA).committedAction, undefined, "stale committedAction removed");
      assert.equal(combat.combatants.get(cA.id).initiative, tick + 3, "initiative moved to tick + speed");
    });

    // Fails if: a clinch controller who declares a flurry without a clinch action stops releasing the clinch.
    it("[COMBAT-DOCPATHS-03] a flurry with no clinch action releases the clinch for both combatants", async function () {
      const { combat, cA, cD } = await setup();
      const { stampClinchState } = await import("../../../module/rolls/clinch.mjs");
      await stampClinchState(combat, cA, cD, 2);
      assert.equal(flagsOf(combat, cA).clinch?.role, "controller", "precondition: clinch stamped");
      await cA.setFlag("exalted2e", "flurry", { actions: [{ actionKey: "attack" }], count: 1, dicePenalty: 0, speed: 5, dvPenalty: 0 });
      await combat.advanceCurrentByTicks(5);
      await waitFor(() => flagsOf(combat, cA).clinch === undefined && flagsOf(combat, cD).clinch === undefined);
      assert.equal(flagsOf(combat, cA).clinch, undefined, "controller clinch flag removed");
      assert.equal(flagsOf(combat, cD).clinch, undefined, "held clinch flag removed");
    });

    // Fails if: a flurry that contains a clinch action stops keeping the clinch.
    it("[COMBAT-DOCPATHS-04] a flurry containing a clinch action keeps the clinch", async function () {
      const { combat, cA, cD } = await setup();
      const { stampClinchState } = await import("../../../module/rolls/clinch.mjs");
      await stampClinchState(combat, cA, cD, 2);
      await cA.setFlag("exalted2e", "flurry", { actions: [{ actionKey: "clinchHold" }], count: 1, dicePenalty: 0, speed: 5, dvPenalty: 0 });
      await combat.advanceCurrentByTicks(5);
      assert.equal(flagsOf(combat, cA).clinch?.role, "controller", "clinch kept");
      assert.equal(flagsOf(combat, cD).clinch?.role, "held");
    });

    // Fails if: a held clinch participant who comes up next stops being pushed one tick behind the controller.
    it("[COMBAT-DOCPATHS-05] held clinch combatant that comes up next is pushed one tick behind the controller", async function () {
      const { combat, cA, cD } = await setup();
      await cA.setFlag("exalted2e", "clinch", { role: "controller", heldCombatantId: cD.id, controlMargin: 1 });
      await cD.setFlag("exalted2e", "clinch", { role: "held", controllerCombatantId: cA.id });
      await cD.update({ initiative: combat.combatants.get(cA.id).initiative });
      await combat.advanceCurrentByTicks(5);
      await waitFor(() => combat.combatants.get(cD.id).initiative === combat.combatants.get(cA.id).initiative + 1);
      assert.equal(combat.combatants.get(cD.id).initiative, combat.combatants.get(cA.id).initiative + 1,
        "held combatant is exactly 1 tick after the controller");
    });

    // Fails if: restarting a combat stops clearing stale actedThisTick flags or stops refreshing the DV penalties of tick-0 combatants.
    it("[COMBAT-DOCPATHS-06] startCombat clears stale acted flags and refreshes DV penalties at tick 0", async function () {
      const { a, combat, cA } = await setup();
      await a.applyDVPenalty("test", 2, { label: "Quench DV penalty", icon: "icons/svg/hazard.svg" });
      await waitFor(() => a.effects.some(e => e.flags?.exalted2e?.dvRefreshable));
      await cA.setFlag("exalted2e", "actedThisTick", true);
      await combat.combatants.get(cA.id).update({ initiative: 0 });
      await combat.startCombat();
      assert.equal(flagsOf(combat, cA).actedThisTick, undefined, "stale acted flag cleared");
      assert.equal(a.effects.filter(e => e.flags?.exalted2e?.dvRefreshable === true && e.flags?.exalted2e?.dvSticky !== true).length, 0,
        "refreshable DV penalties removed for the tick-0 combatant");
      assert.equal(combat.currentTick, 0);
    });

    // Fails if: the Join Battle pool source stops being Wits+Awareness for characters / combat.joinBattle for NPCs (and 0 otherwise).
    it("[COMBAT-DOCPATHS-07] _joinBattlePoolFor: character Wits+Awareness, NPC joinBattle, other 0", async function () {
      const { combat } = await setup();
      const ch = await createTempCharacter({ name: "Q-CD-JB", wit: 3, abilities: { awareness: 2 } });
      const npc = register(await Actor.create({ name: "Q-CD-JBNPC", type: "npc", system: { combat: { joinBattle: 6 } } }));
      const unit = register(await Actor.create({ name: "Q-CD-JBUnit", type: "unit" }));
      assert.equal(combat._joinBattlePoolFor(ch), 5);
      assert.equal(combat._joinBattlePoolFor(npc), 6);
      assert.equal(combat._joinBattlePoolFor(unit), 0);
    });
  });
}
