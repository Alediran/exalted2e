import { sweep } from "../../_helpers/cleanup.mjs";
import { assertTestWorld } from "../../_helpers/world.mjs";
import { createTempCharacter } from "../../_helpers/actors.mjs";

export function registerDBT(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Deadly Beastman Transformation", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    it("[SPLAT-DBT-02] clearing activeFormId from a warform reverts attributes to base", async () => {
      const actor = await createTempCharacter({
        name: "Q-DBT-Revert",
        str: 2, dex: 2, sta: 2
      });
      await actor.update({ "system.exaltType": "lunar" });

      await actor.createEmbeddedDocuments("Item", [{
        name: "Dire Warform",
        type: "form",
        system: {
          formType: "warform",
          attributes: { strength: 6, dexterity: 5, stamina: 6 }
        }
      }]);
      const warform = actor.items.find(i => i.name === "Dire Warform");
      await actor.update({ "system.splat.lunar.activeFormId": warform.id });
      assert.equal(actor.system.attributes.strength.value, 6);

      await actor.update({ "system.splat.lunar.activeFormId": "" });

      assert.equal(actor.system.attributes.strength.value,  2);
      assert.equal(actor.system.attributes.dexterity.value, 2);
      assert.equal(actor.system.attributes.stamina.value,   2);
    });

    // Fails if: ShapeshiftDialog._prepareContext computes dbtActive wrongly (e.g. true when no form is active, or never true when the warform is active).
    it("[SPLAT-DBT-04] dbtActive is false when no form is active", async () => {
      const actor = await createTempCharacter({ name: "Q-DBT-Inactive", str: 2, dex: 2, sta: 2 });
      await actor.update({ "system.exaltType": "lunar" });

      await actor.createEmbeddedDocuments("Item", [
        { name: "Dire Warform", type: "form",
          system: { formType: "warform", attributes: { strength: 6, dexterity: 5, stamina: 6 } } },
        { name: "DBT Knack", type: "knack", system: { enablesDBT: true } }
      ]);
      const warform = actor.items.find(i => i.name === "Dire Warform");
      const { ShapeshiftDialog } = await import("../../../../module/dialogs/shapeshift-dialog.mjs");

      // activeFormId is "" by default — DBT not active, but the option is offered.
      let ctx = await new ShapeshiftDialog({ actor }, () => {})._prepareContext({});
      assert.equal(ctx.dbtOption?.id, warform.id, "DBT option offered for the warform");
      assert.equal(ctx.dbtActive, false, "dbtActive false when no form active");

      // Control: activating the warform flips the real flag.
      await actor.update({ "system.splat.lunar.activeFormId": warform.id });
      ctx = await new ShapeshiftDialog({ actor }, () => {})._prepareContext({});
      assert.equal(ctx.dbtActive, true, "dbtActive true when the warform is active");
    });
  });
}
