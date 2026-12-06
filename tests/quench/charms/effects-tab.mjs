import { assertTestWorld }     from "../_helpers/world.mjs";
import { sweep }               from "../_helpers/cleanup.mjs";
import { createTempCharacter } from "../_helpers/actors.mjs";
import { createTempCharm }     from "../_helpers/charms.mjs";
import { waitFor }             from "../_helpers/wait.mjs";

async function openEffectsTab(charm) {
  await charm.sheet.render(true);
  await waitFor(() => charm.sheet.rendered && !!charm.sheet.element);
  await charm.sheet.changeTab("tabEffects", "sheet");
  await waitFor(() => !!charm.sheet.element.querySelector(".effects-panel[data-scope='base'] .effects-toolbar"));
  return charm.sheet.element.querySelector(".effects-panel[data-scope='base']");
}
const section = (panel, id) => panel.querySelector(`.effect-section[data-effect='${id}']`);
const pill = (panel, cat) => panel.querySelector(`.effects-pill[data-category='${cat}']`);

export function registerCharmEffectsTab(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Charm Effects tab UI", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    async function setup() {
      const actor = await createTempCharacter({ name: "Effects Tab Actor" });
      const charm = await createTempCharm(actor, { name: "Effects Tab Charm" });
      return { actor, charm };
    }

    it("[CHARM-EFFECTS-01] renders the toolbar, nine pills and tags every section", async function () {
      const { charm } = await setup();
      const panel = await openEffectsTab(charm);
      assert.ok(panel.querySelector(".effects-search"), "search box");
      assert.ok(panel.querySelector(".effects-active-only"), "active-only toggle");
      assert.equal(panel.querySelectorAll(".effects-pill").length, 9, "All plus 8 categories");
      const sections = panel.querySelectorAll(".effect-section");
      assert.isAbove(sections.length, 90);
      assert.equal(panel.querySelectorAll(".effect-section[data-effect]").length, sections.length);
      await charm.sheet.close();
    });

    it("[CHARM-EFFECTS-02] with nothing enabled, active-only turns itself off and every row shows", async function () {
      const { charm } = await setup();
      const panel = await openEffectsTab(charm);
      assert.isFalse(panel.querySelector(".effects-active-only").checked);
      assert.isFalse(section(panel, "attackBonus").hidden);
      assert.isFalse(section(panel, "dvBonus").hidden);
      await charm.sheet.close();
    });

    it("[CHARM-EFFECTS-03] active-only is manual; once on only enabled effects show, and pills filter by category", async function () {
      const { charm } = await setup();
      await charm.update({ "system.attackBonus.enabled": true, "system.dvBonus.enabled": true });
      const panel = await openEffectsTab(charm);
      assert.isFalse(panel.querySelector(".effects-active-only").checked, "stays off until the user turns it on");
      assert.isFalse(section(panel, "soakBonus").hidden, "inactive effect still visible");
      const toggle = panel.querySelector(".effects-active-only");
      toggle.checked = true;
      toggle.dispatchEvent(new Event("change", { bubbles: true }));
      assert.isFalse(section(panel, "attackBonus").hidden);
      assert.isFalse(section(panel, "dvBonus").hidden);
      assert.isTrue(section(panel, "soakBonus").hidden, "inactive effect hidden once active-only is on");
      assert.equal(pill(panel, "attack").querySelector(".effects-pill-count").textContent, "1");

      pill(panel, "defense").click();
      assert.isTrue(section(panel, "attackBonus").hidden, "attack hidden under Defense pill");
      assert.isFalse(section(panel, "dvBonus").hidden);
      await charm.sheet.close();
    });

    it("[CHARM-EFFECTS-04] search matches names across categories", async function () {
      const { charm } = await setup();
      const panel = await openEffectsTab(charm);
      pill(panel, "attack").click();
      const search = panel.querySelector(".effects-search");
      search.value = "soak";
      search.dispatchEvent(new Event("input", { bubbles: true }));
      assert.isFalse(section(panel, "soakBonus").hidden, "search ignores the Attack pill");
      assert.isTrue(section(panel, "attackBonus").hidden);
      await charm.sheet.close();
    });

    it("[CHARM-EFFECTS-05] the chevron collapses an enabled row", async function () {
      const { charm } = await setup();
      await charm.update({ "system.dvBonus.enabled": true });
      const panel = await openEffectsTab(charm);
      const row = section(panel, "dvBonus");
      assert.isFalse(row.classList.contains("effect-collapsed"));
      row.querySelector(".effects-chevron").click();
      assert.isTrue(row.classList.contains("effect-collapsed"));
      await charm.sheet.close();
    });

    it("[CHARM-EFFECTS-06] pill and collapse state survive an auto-save re-render", async function () {
      const { charm } = await setup();
      await charm.update({ "system.attackBonus.enabled": true, "system.dvBonus.enabled": true });
      let panel = await openEffectsTab(charm);
      pill(panel, "defense").click();
      section(panel, "dvBonus").querySelector(".effects-chevron").click();

      await charm.update({ "system.attackBonus.accuracyDice": "2" });
      await waitFor(() => {
        const p = charm.sheet.element?.querySelector(".effects-panel[data-scope='base']");
        return p && p !== panel;
      });
      panel = charm.sheet.element.querySelector(".effects-panel[data-scope='base']");
      assert.isTrue(pill(panel, "defense").classList.contains("active"), "pill kept");
      assert.isTrue(section(panel, "dvBonus").classList.contains("effect-collapsed"), "collapse kept");
      await charm.sheet.close();
    });

    it("[CHARM-EFFECTS-07] an upgrade tier gets its own toolbar without pills", async function () {
      const { charm } = await setup();
      await charm.update({ "system.upgradeTiers": [{ label: "Tier A" }] });
      const panel = await openEffectsTab(charm);
      const tier = charm.sheet.element.querySelector(".effects-panel[data-scope='tier-0']");
      assert.ok(tier, "tier panel exists");
      assert.ok(tier.querySelector(".effects-toolbar .effects-search"));
      assert.equal(tier.querySelectorAll(".effects-pill").length, 0, "no pills in tiers");
      assert.ok(panel);
      await charm.sheet.close();
    });

    it("[CHARM-EFFECTS-08] editing a field still saves to the same data path", async function () {
      const { charm } = await setup();
      await charm.update({ "system.attackBonus.enabled": true });
      const panel = await openEffectsTab(charm);
      const input = panel.querySelector("input[name='system.attackBonus.accuracyDice']");
      assert.ok(input, "accuracy field present");
      input.value = "4";
      input.dispatchEvent(new Event("change", { bubbles: true }));
      await waitFor(() => charm.system.attackBonus.accuracyDice === "4");
      assert.equal(charm.system.attackBonus.accuracyDice, "4");
      await charm.sheet.close();
    });

    it("[CHARM-EFFECTS-09] a disabled one-control effect is a simple row and an enabled multi-field effect is a box", async function () {
      const { charm } = await setup();
      await charm.update({ "system.attackBonus.enabled": true });
      const panel = await openEffectsTab(charm);
      assert.isTrue(section(panel, "dvHalving").classList.contains("effect-simple"), "flag is a simple row");
      assert.isTrue(section(panel, "incomingAttackDicePenalty").classList.contains("effect-simple"), "number is a simple row");
      assert.isFalse(section(panel, "attackBonus").classList.contains("effect-simple"), "enabled attack bonus is a box");
      assert.isTrue(section(panel, "dvBonus").classList.contains("effect-simple"), "disabled dv bonus is a simple row");
      assert.isTrue(section(panel, "dvBonusFormula").classList.contains("effect-field"), "formula is a field row");
      assert.isTrue(section(panel, "abilityDiceBonus").classList.contains("effect-list"), "add-list is a list row");
      await charm.sheet.close();
    });
  });
}
