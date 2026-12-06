import { rollMassCombatAttack } from "../../../module/rolls/mass-combat-roll.mjs";
import { waitFor } from "../_helpers/wait.mjs";
import { startTempCombat } from "../_helpers/combat.mjs";
import { rollRally } from "../../../module/rolls/unit-action-roll.mjs";
import { stubEvaluateSuccesses, newMessagesSince } from "../_helpers/mass-combat.mjs";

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
    it("[MASS-HESITATION-01] can be set and read on a combatant", async () => {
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
    it("[MASS-HESITATION-02] can be cleared from a combatant", async () => {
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
