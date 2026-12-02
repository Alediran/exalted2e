import { sweep } from "../../_helpers/cleanup.mjs";
import { assertTestWorld } from "../../_helpers/world.mjs";
import { createTempCharacter } from "../../_helpers/actors.mjs";

export function registerCasteAttributes(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("caste attributes — Lunar / Alchemical", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    it("[SPLAT-CASTE-01] Lunar Full Moon caste sets attribute caste flags on physical attrs", async () => {
      const actor = await createTempCharacter({ name: "Q-Lunar-Full" });
      await actor.update({ "system.exaltType": "lunar" });
      await actor.update({ "system.caste": "full" });

      assert.equal(actor.system.attributes.strength.caste, true);
      assert.equal(actor.system.attributes.dexterity.caste, true);
      assert.equal(actor.system.attributes.stamina.caste, true);
      assert.equal(actor.system.attributes.charisma.caste, false);
      assert.equal(actor.system.attributes.wits.caste, false);
    });

    it("[SPLAT-CASTE-02] Switching Lunar caste rewrites attribute caste flags", async () => {
      const actor = await createTempCharacter({ name: "Q-Lunar-Switch" });
      await actor.update({ "system.exaltType": "lunar" });
      await actor.update({ "system.caste": "full" });
      assert.equal(actor.system.attributes.strength.caste, true);

      await actor.update({ "system.caste": "no" });
      assert.equal(actor.system.attributes.strength.caste, false);
      assert.equal(actor.system.attributes.perception.caste, true);
      assert.equal(actor.system.attributes.intelligence.caste, true);
      assert.equal(actor.system.attributes.wits.caste, true);
    });
  });
}
