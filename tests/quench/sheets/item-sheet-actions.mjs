// tests/quench/sheets/item-sheet-actions.mjs
// Charm sheet (cost formula preview, charm drop zones) and generic item sheet (manse,
// familiar and cult drop zones).

import { sweep, register }                      from "../_helpers/cleanup.mjs";
import { assertTestWorld }                      from "../_helpers/world.mjs";
import { createTempCharacter }                  from "../_helpers/actors.mjs";
import { createTempItem }                       from "../_helpers/items.mjs";
import { stubNotify }                           from "../_helpers/stubs.mjs";
import { waitFor }                              from "../_helpers/wait.mjs";
import { openSheet, closeSheet, fireDrag }      from "../_helpers/sheet-ui.mjs";

const zoneOf = (sheet, selector) => sheet.element.querySelector(selector);

export function registerItemSheetActions(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Charm sheet — cost preview and drop zones", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    // Fails if: a valid cost formula stops showing its parsed preview, or an invalid one stops
    // showing the parse error.
    it("[SHEET-ITEMACT-01] the cost formula shows a parsed preview, or an error for a bad formula", async () => {
      const actor = await createTempCharacter({ name: "Q-IA-Cost" });
      const charm = await createTempItem(actor, { name: "Q Cost Charm", type: "charm", system: { cost: { formula: "3m, 1wp" } } });
      try {
        const sheet = await openSheet(charm);
        const ok = await waitFor(() => sheet.element.querySelector(".cost-formula-preview .parse-ok"));
        assert.include(ok.textContent, "3m base");
        assert.include(ok.textContent, "1wp");

        await charm.update({ "system.cost.formula": "banana" });
        const bad = await waitFor(() => sheet.element.querySelector(".cost-formula-preview .parse-error"));
        assert.include(bad.textContent, game.i18n.localize("EX2E.CostFormulaError"));
        assert.isNull(sheet.element.querySelector(".cost-formula-preview .parse-ok"), "the preview is replaced by the error");
      } finally { await closeSheet(charm); }
    });

    // Fails if: dropping a charm on the Mirror zone stops storing its uid, the drag-over class
    // sticks after the drop, or a drop that carries no usable data changes the charm.
    it("[SHEET-ITEMACT-02] dropping a charm on the Mirror zone stores its uid; bad drops are ignored", async () => {
      const actor = await createTempCharacter({ name: "Q-IA-Mirror" });
      const host  = await createTempItem(actor, { name: "Q Mirror Host", type: "charm", system: { keywords: ["Mirror"] } });
      const other = await createTempItem(actor, { name: "Q Mirror Target", type: "charm", system: { charmUid: "q-ia-mirror-uid" } });
      const weapon = await createTempItem(actor, { name: "Q Not A Charm", type: "weapon" });
      try {
        const sheet = await openSheet(host);
        const zone = await waitFor(() => zoneOf(sheet, ".charm-drop-zone[data-drop-type='mirror']"));

        fireDrag(zone, "dragover");
        assert.isTrue(zone.classList.contains("drag-over"), "dragover highlights the zone");
        fireDrag(zone, "dragleave");
        assert.isFalse(zone.classList.contains("drag-over"), "dragleave removes the highlight");

        fireDrag(zone, "drop");                                              // no data at all
        fireDrag(zone, "drop", { type: "Actor", uuid: actor.uuid });         // wrong drag type
        fireDrag(zone, "drop", { type: "Item", uuid: weapon.uuid });         // not a charm
        await new Promise(r => setTimeout(r, 300));
        assert.equal(host.system.mirrorId, "", "ignored drops leave the mirror reference empty");

        fireDrag(zone, "drop", { type: "Item", uuid: other.uuid });
        await waitFor(() => host.system.mirrorId === "q-ia-mirror-uid");
        assert.equal(host.system.mirrorId, "q-ia-mirror-uid");
      } finally { await closeSheet(host); }
    });

    // Fails if: dropping on the Merged zone stops appending the charm uid, appends it twice, or
    // the merged list stops showing the charm's name.
    it("[SHEET-ITEMACT-03] dropping a charm on the Merged zone appends its uid once and lists its name", async () => {
      const actor = await createTempCharacter({ name: "Q-IA-Merged" });
      const host  = await createTempItem(actor, { name: "Q Merged Host", type: "charm", system: { keywords: ["Merged"] } });
      const part  = await createTempItem(actor, { name: "Q Merged Part", type: "charm", system: { charmUid: "q-ia-part-uid" } });
      try {
        const sheet = await openSheet(host);
        const zone = await waitFor(() => zoneOf(sheet, ".charm-drop-zone[data-drop-type='merged']"));
        fireDrag(zone, "drop", { type: "Item", uuid: part.uuid });
        await waitFor(() => (host.system.mergedIds ?? []).includes("q-ia-part-uid"));

        const again = await waitFor(() => zoneOf(sheet, ".charm-drop-zone[data-drop-type='merged']"));
        fireDrag(again, "drop", { type: "Item", uuid: part.uuid });
        await new Promise(r => setTimeout(r, 300));
        assert.deepEqual(host.system.mergedIds, ["q-ia-part-uid"], "the same charm is not added twice");

        await waitFor(() => zoneOf(sheet, ".charm-drop-zone[data-drop-type='merged']")?.textContent.includes("Q Merged Part"));
      } finally { await closeSheet(host); }
    });

    // Fails if: dropping on the Enhances zone stops storing the charm uid.
    it("[SHEET-ITEMACT-04] dropping a charm on the Enhances zone stores the enhanced charm uid", async () => {
      const actor = await createTempCharacter({ name: "Q-IA-Enhance" });
      const host  = await createTempItem(actor, { name: "Q Enhancer", type: "charm" });
      const base  = await createTempItem(actor, { name: "Q Enhanced Base", type: "charm", system: { charmUid: "q-ia-base-uid" } });
      try {
        const sheet = await openSheet(host);
        const zone = await waitFor(() => zoneOf(sheet, ".charm-drop-zone[data-drop-type='enhancesCharm']"));
        fireDrag(zone, "drop", { type: "Item", uuid: base.uuid });
        await waitFor(() => host.system.enhancesCharmUid === "q-ia-base-uid");
        assert.equal(host.system.enhancesCharmUid, "q-ia-base-uid");
      } finally { await closeSheet(host); }
    });

    // Fails if: dropping on a prerequisite slot stops writing the charm uid and name into that
    // exact group / alternative, or touches a different slot.
    it("[SHEET-ITEMACT-05] dropping a charm on a prerequisite slot fills that group and alternative", async () => {
      const actor = await createTempCharacter({ name: "Q-IA-Prereq" });
      const host  = await createTempItem(actor, {
        name: "Q Prereq Host", type: "charm",
        system: { prereqGroups: [
          { alternatives: [{ type: "charm" }] },
          { alternatives: [{ type: "charm" }, { type: "charm" }] }
        ] }
      });
      const need = await createTempItem(actor, { name: "Q Needed Charm", type: "charm", system: { charmUid: "q-ia-need-uid" } });
      try {
        const sheet = await openSheet(host);
        const zone = await waitFor(() => zoneOf(sheet, ".charm-drop-zone[data-drop-type='prereq'][data-group-index='1'][data-alt-index='1']"));
        fireDrag(zone, "drop", { type: "Item", uuid: need.uuid });
        await waitFor(() => host.system.prereqGroups[1]?.alternatives[1]?.charmUid === "q-ia-need-uid");

        const groups = host.system.prereqGroups;
        assert.equal(groups[1].alternatives[1].charmName, "Q Needed Charm");
        assert.equal(groups[1].alternatives[0].charmUid, "", "the sibling alternative is untouched");
        assert.equal(groups[0].alternatives[0].charmUid, "", "the other group is untouched");
      } finally { await closeSheet(host); }
    });
  });

  describe("Generic item sheet — drop zones", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    // Fails if: the manse background zone stops accepting only backgrounds, or the hearthstone
    // zone stops enforcing the rating cap (background rating minus reduction) with a warning.
    it("[SHEET-ITEMACT-06] a manse accepts a background, then a hearthstone only within the rating cap", async () => {
      const actor = await createTempCharacter({ name: "Q-IA-Manse" });
      const bg    = await createTempItem(actor, { name: "Q Manse Bg", type: "background", system: { value: 3 } });
      const big   = await createTempItem(actor, { name: "Q Big Stone", type: "hearthstone", system: { rating: 5 } });
      const small = await createTempItem(actor, { name: "Q Small Stone", type: "hearthstone", system: { rating: 2 } });
      const manse = await createTempItem(actor, { name: "Q Manse", type: "manse" });
      const warnings = stubNotify("warn");
      const bgZone = (sheet) => zoneOf(sheet, ".manse-drop-zone[data-drop-field='backgroundId']");
      const stoneZone = (sheet) => zoneOf(sheet, ".manse-drop-zone[data-drop-field='hearthstoneId']");
      try {
        const sheet = await openSheet(manse);
        const zone = await waitFor(() => bgZone(sheet));

        fireDrag(zone, "dragover");
        assert.isTrue(zone.classList.contains("drag-over"));
        fireDrag(zone, "dragleave");
        assert.isFalse(zone.classList.contains("drag-over"));

        fireDrag(zone, "drop", { type: "Item", uuid: small.uuid });                 // a hearthstone on the background zone
        fireDrag(zone, "drop", { type: "Actor", uuid: actor.uuid });                // wrong drag type
        fireDrag(zone, "drop");                                                     // no data
        await new Promise(r => setTimeout(r, 300));
        assert.equal(manse.system.backgroundId, "", "wrong item types are ignored");

        fireDrag(zone, "drop", { type: "Item", uuid: bg.uuid });
        await waitFor(() => manse.system.backgroundId === bg.id);

        const sz = await waitFor(() => stoneZone(sheet));
        fireDrag(sz, "drop", { type: "Item", uuid: big.uuid });
        await waitFor(() => warnings.length === 1);
        assert.equal(warnings[0][0], game.i18n.format("EX2E.ManseHearthstoneTooHigh", { cap: 3 }), "the cap (rating 3) is reported");
        assert.equal(manse.system.hearthstoneId, "", "an over-rated hearthstone is refused");

        const sz2 = await waitFor(() => stoneZone(sheet));
        fireDrag(sz2, "drop", { type: "Item", uuid: small.uuid });
        await waitFor(() => manse.system.hearthstoneId === small.id);
        assert.equal(manse.system.hearthstoneId, small.id, "a hearthstone within the cap is accepted");
      } finally { await closeSheet(manse); }
    });

    // Fails if: a familiar stops accepting a background or a linked actor by drop, or accepts
    // an Item on the actor zone.
    it("[SHEET-ITEMACT-07] a familiar accepts a background and a linked actor by drop", async () => {
      const actor  = await createTempCharacter({ name: "Q-IA-Familiar" });
      const spirit = register(await Actor.create({ name: "Q Spirit Body", type: "npc" }));
      const bg     = await createTempItem(actor, { name: "Q Familiar Bg", type: "background", system: { value: 2 } });
      const fam    = await createTempItem(actor, { name: "Q Familiar", type: "familiar" });
      try {
        const sheet = await openSheet(fam);
        const bgDrop = await waitFor(() => zoneOf(sheet, ".background-drop-zone"));
        fireDrag(bgDrop, "drop", { type: "Item", uuid: fam.uuid });                 // not a background
        await new Promise(r => setTimeout(r, 300));
        assert.equal(fam.system.backgroundId, "", "a non-background item is ignored");
        fireDrag(bgDrop, "drop", { type: "Item", uuid: bg.uuid });
        await waitFor(() => fam.system.backgroundId === bg.id);

        const actorDrop = await waitFor(() => zoneOf(sheet, ".familiar-actor-drop-zone"));
        fireDrag(actorDrop, "dragover");
        assert.isTrue(actorDrop.classList.contains("drag-over"));
        fireDrag(actorDrop, "dragleave");
        assert.isFalse(actorDrop.classList.contains("drag-over"));
        fireDrag(actorDrop, "drop", { type: "Item", uuid: bg.uuid });               // an Item, not an Actor
        await new Promise(r => setTimeout(r, 300));
        assert.equal(fam.system.linkedActorId, "", "an item dropped on the actor zone is ignored");
        fireDrag(zoneOf(sheet, ".familiar-actor-drop-zone"), "drop", { type: "Actor", uuid: spirit.uuid });
        await waitFor(() => fam.system.linkedActorId === spirit.id);
        assert.equal(fam.system.linkedActorId, spirit.id);
      } finally { await closeSheet(fam); }
    });

    // Fails if: a cult stops accepting a background by drop.
    it("[SHEET-ITEMACT-08] a cult accepts a background by drop", async () => {
      const actor = await createTempCharacter({ name: "Q-IA-Cult" });
      const bg    = await createTempItem(actor, { name: "Q Cult Bg", type: "background", system: { value: 4 } });
      const cult  = await createTempItem(actor, { name: "Q Cult", type: "cult" });
      try {
        const sheet = await openSheet(cult);
        const zone = await waitFor(() => zoneOf(sheet, ".background-drop-zone"));
        fireDrag(zone, "dragover");
        assert.isTrue(zone.classList.contains("drag-over"));
        fireDrag(zone, "drop", { type: "Item", uuid: bg.uuid });
        await waitFor(() => cult.system.backgroundId === bg.id);
        assert.equal(cult.system.backgroundId, bg.id);
        assert.isFalse(zone.classList.contains("drag-over"), "the highlight is cleared by the drop");
      } finally { await closeSheet(cult); }
    });
  });
}
