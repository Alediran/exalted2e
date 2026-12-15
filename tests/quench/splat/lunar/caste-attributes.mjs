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

    it("[SPLAT-CASTE-03] Switching Solar to Lunar clears the Solar ability caste marks and picks a Lunar caste", async () => {
      const actor = await createTempCharacter({ name: "Q-Splat-SolarToLunar" });
      await actor.update({ "system.exaltType": "solar" });
      await actor.update({ "system.caste": "dawn" });
      assert.equal(actor.system.abilities.archery.caste, true, "Dawn marks Archery");

      await actor.update({ "system.exaltType": "lunar" });
      assert.equal(actor.system.abilities.archery.caste, false, "Solar ability marks are gone");
      assert.ok(Object.keys(game.exalted2e.EX2E.castes.lunar).includes(actor.system.caste), "caste is a Lunar caste");
      const marked = Object.values(actor.system.attributes).filter(a => a.caste).length;
      assert.ok(marked > 0, "the Lunar caste marks its attributes");
    });

    it("[SPLAT-CASTE-04] Switching Lunar to Solar clears the Lunar attribute caste marks", async () => {
      const actor = await createTempCharacter({ name: "Q-Splat-LunarToSolar" });
      await actor.update({ "system.exaltType": "lunar" });
      await actor.update({ "system.caste": "full" });
      assert.equal(actor.system.attributes.strength.caste, true);

      await actor.update({ "system.exaltType": "solar" });
      assert.equal(actor.system.attributes.strength.caste, false, "Lunar attribute marks are gone");
      assert.ok(Object.keys(game.exalted2e.EX2E.castes.solar).includes(actor.system.caste), "caste is a Solar caste");
    });

    it("[SPLAT-CASTE-05] Switching away from Infernal clears the Yozi patron", async () => {
      const actor = await createTempCharacter({ name: "Q-Splat-InfernalAway" });
      await actor.update({ "system.exaltType": "infernal" });
      await actor.update({ "system.caste": "slayer" });
      assert.ok(actor.system.splat.infernal.patron, "the Slayer caste sets a patron");

      await actor.update({ "system.exaltType": "solar" });
      assert.equal(actor.system.splat.infernal.patron, "", "patron is cleared");
    });
  });
}
