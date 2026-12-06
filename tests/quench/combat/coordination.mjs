import { assertTestWorld, getTestScene } from "../_helpers/world.mjs";
import { sweep, register }              from "../_helpers/cleanup.mjs";
import { placeToken }                   from "../_helpers/scenes.mjs";
import { startTempCombat }              from "../_helpers/combat.mjs";

/**
 * Build a one-combatant combat, give a separate actor a coordination AE
 * expiring at `expiryOffset` ticks relative to the tick the committed action
 * lands on, commit the combatant for `speed` ticks, and return the AE id
 * together with the target actor. The loop under test is in
 * ExaltedCombat#advanceCurrentByTicks (it scans every game actor).
 */
async function commitWithCoordinationAE(expiryOffset, speed = 3) {
  const actor  = await Actor.create({ name: "QCoordActor",  type: "character" });
  const target = await Actor.create({ name: "QCoordTarget", type: "character" });
  register(actor);
  register(target);
  await placeToken(actor, getTestScene(), { x: 0, y: 0 });
  const combat = await startTempCombat([actor]);

  // advanceCurrentByTicks sets the committer's initiative to currentTick + speed
  // and, as the only combatant, it is then the combatant that sets newTick.
  const newTick = combat.currentTick + speed;
  const [ae] = await target.createEmbeddedDocuments("ActiveEffect", [{
    name: "Test Coordination",
    flags: {
      exalted2e: {
        dvPenalty:          { type: "both", value: 2 },
        dvRefreshable:      false,
        coordinationExpiry: { tick: newTick + expiryOffset }
      }
    }
  }]);

  await combat.advanceCurrentByTicks(speed);
  return { combat, target, aeId: ae.id, newTick };
}

export function registerCoordinationTests(context) {
  const { describe, it, assert, before, afterEach } = context;

  before(assertTestWorld);
  afterEach(sweep);

  describe("coordination AE expiry", () => {
    // Fails if: the coordination expiry loop in ExaltedCombat#advanceCurrentByTicks uses `<=` instead of `<` (or deletes AEs whose expiry tick equals the new tick).
    it("[COMBAT-COORD-01] AE with expiry.tick=5 persists while newTick=5", async function () {
      this.timeout(20000);
      const { combat, target, aeId, newTick } = await commitWithCoordinationAE(0);

      assert.equal(combat.combatant?.initiative, newTick,
        "precondition: the wheel landed on the tick the AE expires at");
      assert.ok(target.effects.get(aeId),
        "AE whose expiry tick equals the new tick should survive");
    });

    // Fails if: the coordination expiry loop in ExaltedCombat#advanceCurrentByTicks stops deleting AEs whose expiry tick is below the new tick.
    it("[COMBAT-COORD-02] AE with expiry.tick=4 is removed when newTick=5", async function () {
      this.timeout(20000);
      const { combat, target, aeId, newTick } = await commitWithCoordinationAE(-1);

      assert.equal(combat.combatant?.initiative, newTick,
        "precondition: the wheel landed on the expected tick");
      assert.notOk(target.effects.get(aeId),
        "AE whose expiry tick is below the new tick should be removed");
    });
  });
}
