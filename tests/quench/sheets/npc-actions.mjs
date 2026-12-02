// tests/quench/sheets/npc-actions.mjs
// NpcSheet._prepareContext (combo previews, Extra health levels) and its dot / box click
// wiring.

import { sweep, register }       from "../_helpers/cleanup.mjs";
import { assertTestWorld }       from "../_helpers/world.mjs";
import { createTempItem }        from "../_helpers/items.mjs";
import { waitFor }               from "../_helpers/wait.mjs";
import { openSheet, closeSheet } from "../_helpers/sheet-ui.mjs";

async function createNpc(name, system = {}) {
  return register(await Actor.create({ name, type: "npc", system }));
}

export function registerNpcActions(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("NPC sheet — context and interactions", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    // Fails if: combo rows stop summing the member charms' costs, stop counting charms that
    // no longer exist, or stop disabling activation when no member charm resolves.
    it("[SHEET-NPCACT-01] combo rows preview the summed cost and count missing charms", async () => {
      const npc = await createNpc("Q-NPC-Combo");
      const a = await createTempItem(npc, { name: "Q Combo A", type: "charm", system: { charmUid: "q-npc-a", cost: { formula: "3m, 1wp" } } });
      const b = await createTempItem(npc, { name: "Q Combo B", type: "charm", system: { charmUid: "q-npc-b", cost: { formula: "2m" } } });
      const combo = await createTempItem(npc, {
        name: "Q Combo Mixed", type: "combo", system: { charmUids: ["q-npc-a", "q-npc-b", "q-npc-gone"] }
      });
      const ghost = await createTempItem(npc, {
        name: "Q Combo Ghost", type: "combo", system: { charmUids: ["q-npc-gone"] }
      });

      const ctx = await npc.sheet._prepareContext({});
      const mixed = ctx.combos.find(c => c.id === combo.id);
      assert.equal(mixed.totalCount, 3);
      assert.equal(mixed.missingCount, 1, "one charm is no longer on the actor");
      assert.equal(mixed.costPreview, "5m 1wp", "motes and willpower are summed across the combo");
      assert.isTrue(mixed.canActivate);
      assert.deepEqual(mixed.iconStrip.map(i => i.id), [a.id, b.id], "icon strip lists the resolved charms in order");

      const empty = ctx.combos.find(c => c.id === ghost.id);
      assert.equal(empty.missingCount, 1);
      assert.equal(empty.costPreview, "");
      assert.isFalse(empty.canActivate, "a combo with no resolvable charm cannot be activated");
    });

    // Fails if: an Extra's three-level health display stops showing damage in worst-first
    // order, or a non-Extra stops reporting no extra levels.
    it("[SHEET-NPCACT-02] an Extra's health levels show damage worst-first; a regular NPC has none", async () => {
      const regular = await createNpc("Q-NPC-Regular");
      assert.isNull((await regular.sheet._prepareContext({})).extraHealthLevels);

      const extra = await createNpc("Q-NPC-Extra", { isExtra: true, health: { aggravated: 1, lethal: 1, bashing: 0 } });
      let levels = (await extra.sheet._prepareContext({})).extraHealthLevels;
      assert.deepEqual(levels, [
        { label: "-0",  dmgClass: "aggravated", mark: "X" },
        { label: "-1",  dmgClass: "lethal",     mark: "/" },
        { label: "-3",  dmgClass: "empty",      mark: "" },
        { label: "Inc", dmgClass: "empty",      mark: "" }
      ]);

      await extra.update({ "system.health.bashing": 1 });
      levels = (await extra.sheet._prepareContext({})).extraHealthLevels;
      assert.deepEqual(levels.map(l => l.dmgClass), ["aggravated", "lethal", "bashing", "bashing"],
        "three damage points fill all levels and incapacitate");
      assert.equal(levels[3].mark, "\\", "the Incapacitated box repeats the last level's mark");
    });

    // Fails if: the Extra health boxes stop reaching the rendered sheet.
    it("[SHEET-NPCACT-03] a rendered Extra shows its damaged health boxes", async () => {
      const extra = await createNpc("Q-NPC-ExtraDom", { isExtra: true, health: { lethal: 2 } });
      try {
        const sheet = await openSheet(extra);
        await waitFor(() => sheet.element.querySelectorAll(".health-box.lethal").length === 2);
        assert.equal(sheet.element.querySelectorAll(".health-box.lethal").length, 2, "two lethal boxes");
        assert.equal(sheet.element.querySelectorAll(".health-box").length, 4, "-0, -1, -3 and Inc");
      } finally { await closeSheet(extra); }
    });

    // Fails if: an attribute dot click stops writing the clicked value (NPC dots set the
    // value directly, up to 20).
    it("[SHEET-NPCACT-04] clicking an attribute dot sets the attribute", async () => {
      const npc = await createNpc("Q-NPC-Dot");
      try {
        const sheet = await openSheet(npc);
        const dot = await waitFor(() => sheet.element.querySelector(
          ".dot-rating[data-name='system.attributes.strength.value'] .dot[data-value='7']"));
        dot.click();
        await waitFor(() => npc.system.attributes.strength.value === 7);
        assert.equal(npc.system.attributes.strength.value, 7);
      } finally { await closeSheet(npc); }
    });

    // Fails if: box clicks stop setting the clicked box, or clicking the first box while only
    // it is filled stops clearing the track to its minimum.
    it("[SHEET-NPCACT-05] clicking willpower boxes sets the value; the first box toggles off", async () => {
      const npc = await createNpc("Q-NPC-Box", { willpower: { value: 3, max: 8 } });
      const boxAt = (sheet, v) => sheet.element.querySelector(
        `.box-rating[data-name='system.willpower.value'] .box[data-value='${v}']`);
      try {
        const sheet = await openSheet(npc);
        (await waitFor(() => boxAt(sheet, 6))).click();
        await waitFor(() => npc.system.willpower.value === 6);

        (await waitFor(() => boxAt(sheet, 1))).click();
        await waitFor(() => npc.system.willpower.value === 1);
        assert.equal(npc.system.willpower.value, 1, "clicking box 1 sets the value to 1");

        // Wait for the re-rendered track to carry the new current value before the second click.
        await waitFor(() => sheet.element.querySelector(
          ".box-rating[data-name='system.willpower.value']")?.dataset.current === "1");
        boxAt(sheet, 1).click();
        await waitFor(() => npc.system.willpower.value === 0);
        assert.equal(npc.system.willpower.value, 0, "clicking box 1 again clears to the minimum");
      } finally { await closeSheet(npc); }
    });
  });
}
