import { assertTestWorld } from "../_helpers/world.mjs";
import { rollMassCombatAttack } from "../../../module/rolls/mass-combat-roll.mjs";
import { stubEvaluateSuccesses, newMessagesSince } from "../_helpers/mass-combat.mjs";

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
    it("[MASS-UNITATTACKS-01] posts a chat message", async () => {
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
    it("[MASS-UNITATTACKS-02] defender magnitude is ≤ initial value after engagement", async () => {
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
    it("[MASS-UNITATTACKS-03] magnitude does not increase after receiving damage", async () => {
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
