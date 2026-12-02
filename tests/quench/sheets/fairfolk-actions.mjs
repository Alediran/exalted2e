// tests/quench/sheets/fairfolk-actions.mjs
// FairFolkSheet._prepareContext (charm groups, prerequisites, submodules, intimacies,
// training ledger) and its dot-rating click wiring.

import { sweep, register }       from "../_helpers/cleanup.mjs";
import { assertTestWorld }       from "../_helpers/world.mjs";
import { createTempItem }        from "../_helpers/items.mjs";
import { waitFor }               from "../_helpers/wait.mjs";
import { openSheet, closeSheet } from "../_helpers/sheet-ui.mjs";

async function createFairfolk(name) {
  return register(await Actor.create({ name, type: "fairfolk" }));
}

export function registerFairfolkActions(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Fair Folk sheet — context and interactions", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    // Fails if: Fair Folk charms stop being grouped by grace in cup/ring/staff/sword/heart
    // order, a multi-purchase charm stops collapsing into one group, or the prerequisite
    // report for an unmet charm prerequisite goes missing.
    it("[SHEET-FFACT-01] charms group by grace in order, multi-purchase charms collapse, prerequisites are reported", async () => {
      const actor = await createFairfolk("Q-FF-Charms");
      const mk = (selectedOption) => createTempItem(actor, {
        name: "Q Grace Stack", type: "charm",
        system: {
          charmUid: "q-ff-mp-uid", ability: "sword", maxPurchases: "4",
          healthGrant: {
            enabled: true, selectedOption,
            options: [{ label: "Zero", zero: 1 }, { label: "One", one: 1 }]
          }
        }
      });
      await mk(0);
      await mk(0);
      await createTempItem(actor, { name: "Q Cup Charm", type: "charm", system: { ability: "cup" } });
      const gated = await createTempItem(actor, {
        name: "Q Heart Charm", type: "charm",
        system: {
          ability: "heart",
          prereqGroups: [{ alternatives: [{ type: "charm", charmUid: "q-missing-uid", charmName: "Q Missing Prereq" }] }]
        }
      });

      const ctx = await actor.sheet._prepareContext({});
      assert.deepEqual(ctx.charmGroups.map(g => g.key), ["cup", "sword", "heart"], "ordered by grace, not by label");

      const sword = ctx.charmGroups.find(g => g.key === "sword");
      assert.equal(sword.charms.length, 0, "the multi-purchase charm is not listed twice");
      assert.equal(sword.multiPurchaseGroups.length, 1);
      const mp = sword.multiPurchaseGroups[0];
      assert.equal(mp.instances.length, 2);
      assert.equal(mp.summary, "Zero ×2", "repeated variants are counted");
      assert.deepEqual(mp.pipData, { current: 2, max: 4 });
      assert.isFalse(mp.isExpanded);

      const report = ctx.charmPrereqs[gated.id];
      assert.isTrue(report.has, "the charm has prerequisites");
      assert.isFalse(report.met, "the missing prerequisite is not met");
      assert.isString(report.missing);
      assert.isAbove(report.missing.length, 0, "the missing prerequisite is named");
    });

    // Fails if: submodules stop attaching to their parent charm, orphaned submodules stop
    // falling into the orphan bucket, or submodules leak into the grace groups.
    it("[SHEET-FFACT-02] submodules attach to their parent charm; orphans get their own bucket", async () => {
      const actor  = await createFairfolk("Q-FF-Submodules");
      const parent = await createTempItem(actor, { name: "Q Parent Charm", type: "charm", system: { ability: "ring" } });
      const child  = await createTempItem(actor, {
        name: "Q Child Module", type: "charm",
        system: { ability: "ring", isSubmodule: true, parentCharmId: parent.id }
      });
      const orphan = await createTempItem(actor, {
        name: "Q Orphan Module", type: "charm",
        system: { ability: "ring", isSubmodule: true, parentCharmId: "" }
      });

      const ctx = await actor.sheet._prepareContext({});
      assert.deepEqual(ctx.submodulesByParent[parent.id].map(i => i.id), [child.id]);
      assert.deepEqual(ctx.submodulesByParent["__orphan__"].map(i => i.id), [orphan.id]);
      const listed = ctx.charmGroups.flatMap(g => g.charms.map(c => c.id));
      assert.deepEqual(listed, [parent.id], "only the parent charm is listed in the grace group");
    });

    // Fails if: intimacy ablation dots stop following Conviction and damage, or the training
    // ledger stops carrying an index and a date.
    it("[SHEET-FFACT-03] intimacy ablation dots and training ledger rows are prepared", async () => {
      const actor = await createFairfolk("Q-FF-Bio");
      await actor.update({ "system.virtues.conviction.value": 2 });
      await createTempItem(actor, { name: "Q Fae Intimacy", type: "intimacy", system: { ablationDamage: 1 } });
      await actor.update({
        "system.trainingLedger": [
          { charmId: "q-charm", charmName: "Q Training", xpCost: 3, startDate: Date.now() },
          { charmId: "q-undated", charmName: "Q Undated", xpCost: 1, startDate: 0 }
        ]
      });

      const ctx = await actor.sheet._prepareContext({});
      assert.deepEqual(ctx.intimacies[0].ablationDots.map(d => d.filled), [true, false],
        "two dots (Conviction 2), one filled (1 damage)");
      assert.deepEqual(ctx.trainingEntries.map(e => e.index), [0, 1]);
      assert.notEqual(ctx.trainingEntries[0].dateText, "—", "a dated entry shows a date");
      assert.equal(ctx.trainingEntries[1].dateText, "—", "an undated entry shows a dash");
      assert.isTrue(ctx.trainingCharmIds["q-charm"]);
    });

    // Fails if: clicking an ability dot on the Fair Folk sheet stops writing the clicked
    // value to the actor.
    it("[SHEET-FFACT-04] clicking an ability dot sets that ability's value", async () => {
      const actor = await createFairfolk("Q-FF-Dot");
      try {
        const sheet = await openSheet(actor);
        const track = await waitFor(() => [...sheet.element.querySelectorAll(".dot-rating[data-name]")]
          .find(t => /^system\.abilities\.\w+\.value$/.test(t.dataset.name)));
        const path = track.dataset.name;
        const before = foundry.utils.getProperty(actor, path);
        const target = before === 3 ? 2 : 3;
        track.querySelector(`.dot[data-value="${target}"]`).click();
        await waitFor(() => foundry.utils.getProperty(actor, path) === target);
        assert.equal(foundry.utils.getProperty(actor, path), target, `${path} follows the clicked dot`);
      } finally { await closeSheet(actor); }
    });
  });
}
