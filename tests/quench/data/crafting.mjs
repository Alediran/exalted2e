import { sweep }             from "../_helpers/cleanup.mjs";
import { assertTestWorld }   from "../_helpers/world.mjs";
import { createTempCharacter } from "../_helpers/actors.mjs";
import { waitFor } from "../_helpers/wait.mjs";

/**
 * Build an un-rendered CraftingRollDialog for a project and drive its real
 * action handlers (the private #onRetry/#onComplete/#onAbandon statics are
 * registered in DEFAULT_OPTIONS.actions). close() is stubbed because the app
 * was never rendered.
 */
async function makeDialog(actor, project) {
  const { CraftingRollDialog } = await import("../../../module/dialogs/crafting-roll-dialog.mjs");
  const resolved = [];
  const dlg = new CraftingRollDialog(
    { project, actor, craftExcellencies: [], craftCharms: [] },
    v => resolved.push(v)
  );
  dlg.close = async () => {};
  return { CraftingRollDialog, dlg, resolved };
}

export function registerCrafting(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("crafting projects — data layer", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    // Fails if: the craftingProjects element schema loses/changes its targetResources 1..5 bounds
    // or size/status choices, or the dialog helpers stop accepting a stored project record.
    it("[DATA-CRAFTING-01] new project is appended with correct fields", async () => {
      const actor = await createTempCharacter({ name: "Crafting Test Actor" });
      const { craftingDifficulty } = await import("../../../module/helpers/crafting-helpers.mjs");

      const projects = foundry.utils.deepClone(actor.system.craftingProjects ?? []);
      projects.push({
        id:              "cr1-test-id",
        name:            "Exceptional Straight Sword",
        size:            "small",
        targetResources: 3,
        isPerfect:       true,
        bonusDice:       0,
        status:          "active"
      });
      await actor.update({ "system.craftingProjects": projects });

      const stored = actor.system.craftingProjects;
      assert.equal(stored.length, 1, "one project stored");
      assert.equal(stored[0].name, "Exceptional Straight Sword");
      assert.equal(stored[0].status, "active");
      // The dialog derives its difficulty from the stored record: target 3 + 5 for a perfect item.
      assert.equal(craftingDifficulty(stored[0]), 8, "stored record feeds the dialog difficulty (3 + 5 perfect)");

      // Schema bounds: targetResources is 1..5, so an out-of-range value must never be stored.
      try {
        const bad = foundry.utils.deepClone(actor.system.craftingProjects);
        bad[0].targetResources = 9;
        await actor.update({ "system.craftingProjects": bad });
      } catch (_e) { /* rejected by validation: expected */ }
      assert.ok(actor.system.craftingProjects[0].targetResources <= 5, "targetResources never exceeds the schema max of 5");
      // Invalid status choice must not be stored either.
      try {
        const bad = foundry.utils.deepClone(actor.system.craftingProjects);
        bad[0].status = "bogus";
        await actor.update({ "system.craftingProjects": bad });
      } catch (_e) { /* rejected by validation: expected */ }
      assert.notEqual(actor.system.craftingProjects[0].status, "bogus", "status outside the choices list is not stored");
    });

    // Fails if: CraftingRollDialog.open stops splitting craft charms into excellencies vs
    // other charms, mishandles "none", drops the first/second/third ordering, or lets a
    // non-craft charm in.
    it("[DATA-CRAFTING-02] only non-excellency craft charms pass the dialog filter", async () => {
      const actor = await createTempCharacter({ name: "Crafting Charm Actor" });

      await actor.createEmbeddedDocuments("Item", [
        { name: "Fire-Forged Excellence", type: "charm", system: { ability: "craft", excellency: "" } },
        { name: "Plain None Charm",       type: "charm", system: { ability: "craft", excellency: "none" } },
        { name: "Melee Charm",            type: "charm", system: { ability: "melee", excellency: "" } },
        { name: "Craft Third Exc",        type: "charm", system: { ability: "craft", excellency: "third" } },
        { name: "Craft Excellency",       type: "charm", system: { ability: "craft", excellency: "first" } },
        { name: "Craft Second Exc",       type: "charm", system: { ability: "craft", excellency: "second" } },
      ]);

      const { CraftingRollDialog } = await import("../../../module/dialogs/crafting-roll-dialog.mjs");
      const proto = CraftingRollDialog.prototype;
      const hadOwn = Object.prototype.hasOwnProperty.call(proto, "render");
      const origRender = proto.render;
      let captured = null;
      // Capture the dialog open() builds instead of rendering it, then settle its promise.
      proto.render = function () { captured = this; this._resolve(false); return this; };
      try {
        await CraftingRollDialog.open({ id: "p", name: "X", size: "small", targetResources: 1 }, actor);
      } finally {
        if (hadOwn) proto.render = origRender; else delete proto.render;
      }

      assert.ok(captured, "open() built a dialog");
      assert.deepEqual(
        captured._craftCharms.map(c => c.name).sort(),
        ["Fire-Forged Excellence", "Plain None Charm"],
        "only non-excellency craft charms are offered as selectable charms"
      );
      assert.deepEqual(
        captured._craftExcellencies.map(c => c.name),
        ["Craft Excellency", "Craft Second Exc", "Craft Third Exc"],
        "craft excellencies are separated and ordered first, second, third"
      );
    });

    // Fails if: the dialog's retry action stops copying the roll's successes into bonusDice,
    // changes the status away from "active", or stops resolving/closing the dialog.
    it("[DATA-CRAFTING-03] retry path writes bonusDice to project, status stays active", async () => {
      const actor = await createTempCharacter({ name: "Crafting Retry Actor" });

      await actor.update({
        "system.craftingProjects": [{
          id: "cr3-id", name: "Longbow", size: "large",
          targetResources: 2, isPerfect: false, bonusDice: 0, status: "active"
        }]
      });

      const { CraftingRollDialog, dlg, resolved } = await makeDialog(actor, actor.system.craftingProjects[0]);
      dlg._rollResult = { successes: 4, botch: false };
      await CraftingRollDialog.DEFAULT_OPTIONS.actions.retry.call(dlg, null, null);

      const updated = actor.system.craftingProjects.find(p => p.id === "cr3-id");
      assert.equal(updated.bonusDice, 4, "bonusDice updated to the roll's successes");
      assert.equal(updated.status, "active", "status remains active after retry");
      assert.deepEqual(resolved, [true], "dialog promise resolved true");
      assert.equal(dlg._resolved, true, "dialog marked resolved so close() does not resolve false");
    });

    // Fails if: the dialog's complete action stops setting status "completed" (or touches
    // other projects), or the abandon action stops setting "botched".
    it("[DATA-CRAFTING-04] complete path sets status to completed", async () => {
      const actor = await createTempCharacter({ name: "Crafting Complete Actor" });

      await actor.update({
        "system.craftingProjects": [
          { id: "cr4-id",  name: "Fine Dagger", size: "small", targetResources: 2, isPerfect: false, bonusDice: 0, status: "active" },
          { id: "cr4b-id", name: "Other Blade", size: "small", targetResources: 1, isPerfect: false, bonusDice: 0, status: "active" },
        ]
      });

      const first = await makeDialog(actor, actor.system.craftingProjects[0]);
      await first.CraftingRollDialog.DEFAULT_OPTIONS.actions.complete.call(first.dlg, null, null);
      assert.equal(actor.system.craftingProjects[0].status, "completed", "status set to completed");
      assert.equal(actor.system.craftingProjects[1].status, "active", "other project untouched");
      assert.deepEqual(first.resolved, [true], "dialog promise resolved true");

      const second = await makeDialog(actor, actor.system.craftingProjects[1]);
      await second.CraftingRollDialog.DEFAULT_OPTIONS.actions.abandon.call(second.dlg, null, null);
      assert.equal(actor.system.craftingProjects[1].status, "botched", "abandon sets status botched");
      assert.equal(actor.system.craftingProjects[0].status, "completed", "completed project stays completed");
    });

  });

  describe("Crafting workshop & assistants", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    // Fails if: the stored workshop/assistants stop reaching CraftingRollDialog's pre-roll context
    // (selected workshop tier, assistantBonusSuccesses = floor(mortalAides/5) + ...), or the schema drops them.
    it("[DATA-CRAFTING-06] workshop + assistants persist on a crafting project", async () => {
      const actor = await createTempCharacter({ name: "Q-CW-Persist" });
      await actor.update({ "system.craftingProjects": [{
        id: "p1", name: "Sword", size: "small", targetResources: 2, status: "active",
        workshop: "basic", assistants: { mortalAides: 10, lesserArtisans: 3, greaterArtisans: 1, mightyArtisans: 1 },
      }]});
      const p = actor.system.craftingProjects[0];
      assert.equal(p.workshop, "basic", "workshop persisted");
      assert.equal(p.assistants.mortalAides, 10, "assistants persisted");
      // Drive the real dialog context from the stored record: 10/5 + floor(3/2) + 1*4 + 1*6 = 13.
      const { dlg } = await makeDialog(actor, p);
      const ctx = await dlg._prepareContext({});
      assert.equal(ctx.phase, "preroll", "pre-roll phase");
      assert.deepEqual(ctx.workshopOptions.filter(o => o.selected).map(o => o.value), ["basic"],
        "stored workshop tier is the selected option");
      assert.equal(ctx.assistantBonus, 13, "assistant bonus successes derived from stored assistants");
      assert.equal(ctx.assistants.greaterArtisans, 1, "stored assistants passed through to the dialog");
    });

    // Fails if: actorHasWordsAsWorkshop stops honouring permanent/active charms or ignoring dormant
    // ones, or the dialog/effectiveWorkshopMod stops applying the Master's-floor waiver from it.
    it("[DATA-CRAFTING-07] actorHasWordsAsWorkshop detects an active charm, ignores an inactive one", async () => {
      const actor = await createTempCharacter({ name: "Q-CW-Waiver" });
      const { actorHasWordsAsWorkshop } = await import("../../../module/helpers/crafting-helpers.mjs");
      await actor.createEmbeddedDocuments("Item", [{
        name: "Dormant WaW", type: "charm",
        system: { ability: "craft", duration: "instant", wordsAsWorkshop: true, active: false }
      }]);
      assert.equal(actorHasWordsAsWorkshop(actor), null, "inactive instant charm not detected");
      const [perm] = await actor.createEmbeddedDocuments("Item", [{
        name: "Words-as-Workshop Method", type: "charm",
        system: { ability: "craft", duration: "permanent", wordsAsWorkshop: true }
      }]);
      const found = actorHasWordsAsWorkshop(actor);
      assert.ok(found, "permanent WaW charm detected");
      assert.equal(found.id, perm.id, "returns the permanent charm");

      // Downstream effect: dialog context reports the waiver, and the waiver floors penalties at 0 only.
      const { effectiveWorkshopMod } = await import("../../../module/helpers/crafting-helpers.mjs");
      assert.equal(effectiveWorkshopMod("rudimentary", { wordsAsWorkshop: true }), 0, "waiver floors -4 at 0");
      assert.equal(effectiveWorkshopMod("ideal", { wordsAsWorkshop: true }), 4, "waiver never lowers a real bonus");
      assert.equal(effectiveWorkshopMod("rudimentary"), -4, "no waiver keeps the penalty");
      const { dlg } = await makeDialog(actor, { id: "w", name: "X", size: "small", targetResources: 1, workshop: "rudimentary" });
      const ctx = await dlg._prepareContext({});
      assert.equal(ctx.wordsAsWorkshop, true, "dialog context flags the waiver");
      assert.equal(ctx.waiverName, "Words-as-Workshop Method", "dialog context names the waiver charm");
    });

    // Fails if: the sheet's rollArtifactProject handler stops confirming before crafting without
    // ingredients, stops aborting on decline, stops proceeding on accept, or confirms when ingredients exist.
    it("[DATA-CRAFTING-08] artifact ingredients soft-warn: declining aborts the roll", async () => {
      const actor = await createTempCharacter({ name: "Q-CW-Warn" });
      await actor.update({ "system.exaltType": "solar", "system.artifactProjects": [{
        id: "a1", name: "Daiklave", rating: 2, hasIngredients: false,
        targetSuccesses: 10, currentSuccesses: 0, status: "active",
      }]});

      const { ArtifactCraftingDialog } = await import("../../../module/dialogs/artifact-crafting-dialog.mjs");
      const origOpen    = ArtifactCraftingDialog.open;
      const origConfirm = foundry.applications.api.DialogV2.confirm;
      let opened = false, confirmCalled = false;
      ArtifactCraftingDialog.open = async () => { opened = true; };
      foundry.applications.api.DialogV2.confirm = async () => { confirmCalled = true; return false; };
      try {
        await actor.sheet.render(true);
        await waitFor(() => actor.sheet.rendered && !!actor.sheet.element);
        const btn = await waitFor(() => actor.sheet.element.querySelector("[data-action='rollArtifactProject'][data-project-id='a1']"));
        btn.click();
        await waitFor(() => confirmCalled);
        assert.ok(confirmCalled, "confirm shown for missing ingredients");
        assert.equal(opened, false, "declining aborted before opening the craft dialog");

        // Accepting the warning proceeds to the craft dialog.
        confirmCalled = false;
        foundry.applications.api.DialogV2.confirm = async () => { confirmCalled = true; return true; };
        actor.sheet.element.querySelector("[data-action='rollArtifactProject'][data-project-id='a1']").click();
        await waitFor(() => opened);
        assert.ok(confirmCalled, "confirm shown again");
        assert.equal(opened, true, "accepting opened the craft dialog");

        // With ingredients on hand there is no warning at all.
        opened = false; confirmCalled = false;
        await actor.update({ "system.artifactProjects": [{
          id: "a1", name: "Daiklave", rating: 2, hasIngredients: true,
          targetSuccesses: 10, currentSuccesses: 0, status: "active",
        }]});
        const btn2 = await waitFor(() => actor.sheet.element?.querySelector("[data-action='rollArtifactProject'][data-project-id='a1']"));
        btn2.click();
        await waitFor(() => opened);
        assert.equal(confirmCalled, false, "no confirm when ingredients are on hand");
      } finally {
        ArtifactCraftingDialog.open = origOpen;
        foundry.applications.api.DialogV2.confirm = origConfirm;
        await actor.sheet.close();
      }
    });
  });
}
