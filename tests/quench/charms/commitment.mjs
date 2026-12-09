import { register, sweep }       from "../_helpers/cleanup.mjs";
import { assertTestWorld }       from "../_helpers/world.mjs";
import { createTempCharacter }   from "../_helpers/actors.mjs";

export function registerCharmCommitment(context) {
  const { describe, it, assert, before, afterEach } = context;

  async function setup(name, duration, formula = "4m") {
    const actor = await createTempCharacter({ name });
    register(actor);
    await actor.update({ "system.exaltType": "solar" });
    await actor.update({ "system.motes.peripheral.value": actor.system.motes.peripheral.max });
    const [charm] = await actor.createEmbeddedDocuments("Item", [{
      name: "Test Commit", type: "charm",
      system: { charmType: "reflexive", duration, cost: { formula } }
    }]);
    return { actor, charm };
  }

  describe("Charm mote commitment", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    it("[CHARM-COMMIT-01] a one-scene charm costing 4m lowers effectiveMax by 4 and recovery cannot pass it", async () => {
      const { actor, charm } = await setup("Q-CC-Scene", "oneScene");
      const per = () => actor.system.motes.peripheral;
      const maxBefore = per().effectiveMax;
      await charm.activateCharm({ skipChatCard: true });
      assert.equal(per().effectiveMax, maxBefore - 4, "effectiveMax down by 4");
      assert.equal(per().charmCommitted, 4, "charmCommitted is 4");
      await actor.recoverMotes(100, "peripheral");
      assert.equal(per().value, per().effectiveMax, "recovery stops at effectiveMax");
      assert.isBelow(per().value, per().max, "value is below the total max");
    });

    it("[CHARM-COMMIT-02] toggling the charm off restores the max without refunding the motes", async () => {
      const { actor, charm } = await setup("Q-CC-Off", "oneScene");
      const per = () => actor.system.motes.peripheral;
      const maxBefore = per().effectiveMax;
      await charm.activateCharm({ skipChatCard: true });
      const valueOn = per().value;
      await charm.activateCharm({ skipChatCard: true });
      assert.equal(charm.system.active, false, "charm is off");
      assert.equal(per().effectiveMax, maxBefore, "effectiveMax back to normal");
      assert.equal(per().charmCommitted, 0, "nothing committed");
      assert.equal(per().value, valueOn, "motes were not refunded");
    });

    it("[CHARM-COMMIT-03] an instant charm commits nothing", async () => {
      const { actor, charm } = await setup("Q-CC-Instant", "instant");
      const per = () => actor.system.motes.peripheral;
      const maxBefore = per().effectiveMax;
      await charm.activateCharm({ skipChatCard: true });
      assert.equal(per().effectiveMax, maxBefore, "effectiveMax unchanged");
      assert.equal(per().charmCommitted, 0, "nothing committed");
    });
  });
}
