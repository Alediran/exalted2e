import { assertTestWorld }     from "../_helpers/world.mjs";
import { sweep }               from "../_helpers/cleanup.mjs";
import { createTempCharacter } from "../_helpers/actors.mjs";
import { createTempWeapon }    from "../_helpers/weapons.mjs";
import { waitFor }             from "../_helpers/wait.mjs";

async function openSheet(weapon) {
  await weapon.sheet.render(true);
  await waitFor(() => weapon.sheet.rendered && !!weapon.sheet.element?.querySelector("nav.tabs"));
  return weapon.sheet.element;
}
const tabIds = el => [...el.querySelectorAll("nav.tabs > a")].map(a => a.dataset.tab);

export function registerWeaponSheet(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Weapon sheet tabs and chips", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    async function setup(opts = {}) {
      const actor  = await createTempCharacter({ name: "Weapon Sheet Actor" });
      const weapon = await createTempWeapon(actor, { name: "Weapon Sheet Weapon", ...opts });
      return { actor, weapon };
    }

    // Fails if: the sheet stops rendering Modes and Description tabs, or shows Artifact for a mundane weapon.
    it("[SHEET-WEAPON-01] a mundane weapon shows Modes and Description tabs only", async function () {
      const { weapon } = await setup();
      const el = await openSheet(weapon);
      assert.deepEqual(tabIds(el), ["tabModes", "tabDescription"]);
      assert.ok(el.querySelector(".tab.active[data-tab='tabModes'] .weapon-mode"), "mode card on the active tab");
      await weapon.sheet.close();
    });

    // Fails if: marking a weapon as artifact stops adding the Artifact tab, or its fields are missing.
    it("[SHEET-WEAPON-02] an artifact weapon gets an Artifact tab with its fields", async function () {
      const { weapon } = await setup({ artifact: true });
      const el = await openSheet(weapon);
      assert.deepEqual(tabIds(el), ["tabModes", "tabArtifact", "tabDescription"]);
      await weapon.sheet.changeTab("tabArtifact", "sheet");
      await waitFor(() => !!weapon.sheet.element.querySelector(".tab.active[data-tab='tabArtifact'] [name='system.attunementCost']"));
      await weapon.sheet.close();
    });

    // Fails if: turning artifact off while on the Artifact tab leaves an empty active tab.
    it("[SHEET-WEAPON-03] switching artifact off while on the Artifact tab falls back to Modes", async function () {
      const { weapon } = await setup({ artifact: true });
      await openSheet(weapon);
      await weapon.sheet.changeTab("tabArtifact", "sheet");
      await weapon.update({ "system.artifact": false });
      await waitFor(() => !weapon.sheet.element.querySelector("nav.tabs > a[data-tab='tabArtifact']"));
      assert.ok(weapon.sheet.element.querySelector(".tab.active[data-tab='tabModes']"), "Modes is active");
      await weapon.sheet.close();
    });

    // Fails if: the tag select stops adding chips, accepts duplicates, or the chip remove button stops working.
    it("[SHEET-WEAPON-04] tag select adds chips, ignores duplicates, and the chip button removes", async function () {
      const { weapon } = await setup({ tags: [] });
      const el = await openSheet(weapon);
      const sel = el.querySelector("select.tag-add");
      const tag = sel.querySelectorAll("option")[1].value;
      sel.value = tag;
      sel.dispatchEvent(new Event("change", { bubbles: true }));
      await waitFor(() => weapon.system.modes[0].tags.includes(tag));
      await waitFor(() => weapon.sheet.element.querySelectorAll(".keyword-chip").length === 1);

      const sel2 = weapon.sheet.element.querySelector("select.tag-add");
      sel2.value = tag;
      sel2.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise(r => setTimeout(r, 300));
      assert.equal(weapon.system.modes[0].tags.filter(t => t === tag).length, 1, "no duplicate");

      weapon.sheet.element.querySelector(".keyword-chip-remove").click();
      await waitFor(() => !weapon.system.modes[0].tags.includes(tag));
      await weapon.sheet.close();
    });

    // Fails if: each mode stops rendering its own card, or the remove button stops removing a mode.
    it("[SHEET-WEAPON-05] two modes render two cards and a mode can be removed", async function () {
      const { weapon } = await setup({ modes: [{ name: "Slash" }, { name: "Thrust" }] });
      const el = await openSheet(weapon);
      assert.equal(el.querySelectorAll(".weapon-mode").length, 2);
      el.querySelector(".weapon-mode[data-mode-index='1'] .btn-remove-mode").click();
      await waitFor(() => weapon.system.modes.length === 1);
      await weapon.sheet.close();
    });
  });
}
