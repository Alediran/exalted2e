import { sweep }               from "../_helpers/cleanup.mjs";
import { assertTestWorld }     from "../_helpers/world.mjs";
import { createTempCharacter } from "../_helpers/actors.mjs";

// The character sheet "Splat" tab was removed; its fields now live in the
// header (Lunar Tell, Infernal Favored Yozi), Biography (Infernal Patron),
// Inventory (Lunar Heartsblood), a Background item (Abyssal Whispers) and
// the Clarity box track (Alchemical permanent Clarity as locked boxes).

async function waitFor(predicate, { timeoutMs = 8000, intervalMs = 50 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ok = await predicate();
    if (ok) return ok;
    await new Promise(r => setTimeout(r, intervalMs));
  }
  throw new Error(`waitFor: predicate never returned truthy within ${timeoutMs}ms`);
}

async function renderSheet(actor) {
  await actor.sheet.render(true);
  await waitFor(() => actor.sheet.rendered && !!actor.sheet.element);
  return actor.sheet.element;
}

export function registerSplatRelocation(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Splat fields relocated off the removed Splat tab", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    for (const exaltType of ["abyssal", "infernal", "lunar", "alchemical"]) {
      it(`[SHEET-SPLATMOVE-01] ${exaltType} sheet has no Splat tab`, async () => {
        const actor = await createTempCharacter({ name: `Q-SplatMv-${exaltType}` });
        await actor.update({ "system.exaltType": exaltType });
        const el = await renderSheet(actor);
        assert.notOk(el.querySelector("[data-tab='tabSplat']"), "no tabSplat nav item or panel");
        await actor.sheet.close();
      });
    }

    it("[SHEET-SPLATMOVE-02] Lunar Tell renders in the header with its hide toggle", async () => {
      const actor = await createTempCharacter({ name: "Q-SplatMv-Tell" });
      await actor.update({ "system.exaltType": "lunar", "system.splat.lunar.tell": "silver eyes" });
      const el = await renderSheet(actor);
      const input = el.querySelector(".character-header input[name='system.splat.lunar.tell']");
      assert.ok(input, "Tell input is inside the character header");
      assert.equal(input.value, "silver eyes");
      assert.ok(el.querySelector(".character-header [data-action='toggleTellHidden']"), "hide toggle in header");
      assert.notOk(el.querySelector("[data-tab='tabBiography'] input[name='system.splat.lunar.tell']"),
        "Tell no longer duplicated on Biography");
      await actor.sheet.close();
    });

    it("[SHEET-SPLATMOVE-03] Lunar Heartsblood library renders on the Inventory tab", async () => {
      const actor = await createTempCharacter({ name: "Q-SplatMv-Heartsblood" });
      await actor.update({ "system.exaltType": "lunar" });
      const el = await renderSheet(actor);
      // `.tab` = the panel; the nav icon <a data-tab="tabInventory"> renders first.
      const inv = el.querySelector(".tab[data-tab='tabInventory']");
      assert.ok(inv, "Inventory tab panel rendered");
      assert.ok(inv?.querySelector(".heartsblood-section"), "heartsblood section in Inventory");
      assert.ok(inv?.querySelector("[data-action='createForm']"), "add-form button in Inventory toolbar");
      await actor.sheet.close();
    });

    it("[SHEET-SPLATMOVE-04] Heartsblood rows show type + attributes and toggle the active form", async () => {
      const actor = await createTempCharacter({ name: "Q-SplatMv-HBRows" });
      await actor.update({ "system.exaltType": "lunar" });
      const [wolf] = await actor.createEmbeddedDocuments("Item", [{
        name: "Wolf", type: "form",
        system: { formType: "animal", attributes: { strength: 3, dexterity: 4, stamina: 3 } }
      }]);
      let el = await renderSheet(actor);
      const row = () => actor.sheet.element.querySelector(`.heartsblood-row[data-form-id='${wolf.id}']`);
      await waitFor(() => row());
      assert.equal(row().querySelector(".keyword-tag").textContent.trim(), game.i18n.localize("EX2E.FormAnimal"));
      assert.match(row().querySelector(".heartsblood-attrs").textContent, /3[\s\S]*4[\s\S]*3/);
      assert.notOk(el.querySelector(".heartsblood-empty"), "no empty-state text when forms exist");

      // Assume the form from the row button ...
      row().querySelector("[data-action='setActiveForm']").click();
      await waitFor(() => actor.system.splat.lunar.activeFormId === wolf.id);
      await waitFor(() => row()?.classList.contains("is-active"));
      assert.ok(row().querySelector(".heartsblood-badge--active"), "active badge shown");

      // ... and clicking it again returns to human shape.
      row().querySelector("[data-action='setActiveForm']").click();
      await waitFor(() => actor.system.splat.lunar.activeFormId === "");
      await actor.sheet.close();
    });

    it("[SHEET-SPLATMOVE-05] Heartsblood shows an empty state with no forms", async () => {
      const actor = await createTempCharacter({ name: "Q-SplatMv-HBEmpty" });
      await actor.update({ "system.exaltType": "lunar" });
      const el = await renderSheet(actor);
      assert.ok(el.querySelector(".heartsblood-empty"), "empty-state text shown");
      await actor.sheet.close();
    });

    it("[SHEET-SPLATMOVE-06] non-Lunar sheets render no Heartsblood section", async () => {
      const actor = await createTempCharacter({ name: "Q-SplatMv-NoHeartsblood" });
      const el = await renderSheet(actor);
      assert.notOk(el.querySelector(".heartsblood-section"));
      await actor.sheet.close();
    });

    it("[SHEET-SPLATMOVE-07] Infernal Favored Yozi select is in the header; Patron shows on Biography", async () => {
      const actor = await createTempCharacter({ name: "Q-SplatMv-Infernal" });
      await actor.update({ "system.exaltType": "infernal", "system.caste": "slayer" });
      await waitFor(() => actor.system.splat.infernal.patron === "malfeas");
      const el = await renderSheet(actor);
      const select = el.querySelector(".character-header .identity-row select[name='system.splat.infernal.favoredYozi']");
      assert.ok(select, "Favored Yozi select in the identity row");
      const patron = el.querySelector("[data-tab='tabBiography'] .infernal-patron-value");
      assert.ok(patron, "Patron row on Biography");
      assert.equal(patron.textContent.trim(), game.i18n.localize(game.exalted2e.EX2E.yoziPatrons.malfeas));
      assert.notOk(el.querySelector("[name='system.splat.infernal.patron']"), "Patron is read-only (no input)");
      await actor.sheet.close();
    });

    it("[SHEET-SPLATMOVE-08] Abyssal @whispers reads the Whispers Background rating", async () => {
      const actor = await createTempCharacter({ name: "Q-SplatMv-Whispers" });
      await actor.update({ "system.exaltType": "abyssal" });
      assert.equal(actor.getRollData().whispers, 0, "0 without a Whispers Background");
      await actor.createEmbeddedDocuments("Item", [{
        name: "Whispers", type: "background", system: { backgroundType: "whispers", value: 3 }
      }]);
      assert.equal(actor.getRollData().whispers, 3);
    });

    it("[SHEET-SPLATMOVE-09] Alchemical permanent Clarity renders as locked boxes on the Clarity track", async () => {
      const actor = await createTempCharacter({ name: "Q-SplatMv-Clarity" });
      // Essence 7, no Exemplars -> permanent Clarity 2.
      await actor.update({ "system.exaltType": "alchemical", "system.essence.value": 7, "system.limit": 0 });
      assert.equal(actor.system.splat.alchemical.clarity.permanent, 2);
      const el = await renderSheet(actor);
      const track = el.querySelector(".box-rating[data-name='system.limit']");
      assert.ok(track, "Clarity track rendered");
      assert.equal(track.querySelectorAll(".box.locked").length, 2, "2 locked floor boxes");
      assert.equal(track.querySelectorAll(".box").length, 10);

      // Clicking a locked box changes nothing.
      track.querySelector(".box.locked").dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await new Promise(r => setTimeout(r, 200));
      assert.equal(actor.system.limit, 0, "locked box click is ignored");

      // The first adjustable box (3rd box overall) sets temporary Clarity to 1.
      const firstFree = actor.sheet.element.querySelector(".box-rating[data-name='system.limit'] .box:not(.locked)");
      firstFree.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await waitFor(() => actor.system.limit === 1);
      assert.equal(actor.system.splat.alchemical.clarity.total, 3, "total = permanent 2 + temporary 1");
      await actor.sheet.close();
    });
  });
}
