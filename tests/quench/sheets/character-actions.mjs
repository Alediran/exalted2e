// tests/quench/sheets/character-actions.mjs
// CharacterSheet interactions that run on the rendered DOM: item-row drag, the ammo
// selector, charm-group collapse memory, dot ratings inside item rows / craft variants /
// specialties, the Heart's Blood form select, and the Greater Sign helper functions.

import { sweep, cleanupOnAfter } from "../_helpers/cleanup.mjs";
import { assertTestWorld }                 from "../_helpers/world.mjs";
import { createTempCharacter }             from "../_helpers/actors.mjs";
import { createTempItem }                  from "../_helpers/items.mjs";
import { stubNotify }                      from "../_helpers/stubs.mjs";
import { waitFor }                         from "../_helpers/wait.mjs";
import { openSheet, closeSheet, fireDrag } from "../_helpers/sheet-ui.mjs";

const SHEET_MODULE = "../../../module/sheets/actor/character-sheet.mjs";

export function registerCharacterActions(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Character sheet — DOM interactions", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    // Fails if: item rows stop being draggable, or the drag payload stops carrying the
    // item's uuid (combo builder and attack dialogs read it).
    it("[SHEET-CHARACT-01] dragging an item row sets an Item drag payload with its uuid", async () => {
      const actor = await createTempCharacter({ name: "Q-CA-Drag" });
      const charm = await createTempItem(actor, { name: "Q Drag Charm", type: "charm", system: { ability: "melee" } });
      try {
        const sheet = await openSheet(actor);
        const row = await waitFor(() => sheet.element.querySelector(`.item-row[data-item-id="${charm.id}"]`));
        assert.isTrue(row.draggable, "the row is marked draggable on render");
        const { dataTransfer } = fireDrag(row, "dragstart");
        const payload = JSON.parse(dataTransfer.getData("text/plain"));
        assert.equal(payload.type, "Item");
        assert.equal(payload.uuid, charm.uuid);
      } finally { await closeSheet(actor); }
    });

    // Fails if: choosing ammo in the inventory selector stops writing system.ammo.selectedAmmoId
    // on the weapon (the change goes to the item, not the actor).
    it("[SHEET-CHARACT-02] the inventory ammo selector stores the chosen ammo on the weapon", async () => {
      const actor  = await createTempCharacter({ name: "Q-CA-Ammo" });
      const bow    = await createTempItem(actor, { name: "Q Bow", type: "weapon", system: { modes: [{ name: "Shoot", tags: ["Bow"] }] } });
      const arrows = await createTempItem(actor, { name: "Q Arrow Bundle", type: "ammo", system: { ammoType: "arrows" } });
      try {
        const sheet = await openSheet(actor);
        const sel = await waitFor(() => sheet.element.querySelector(`select.ammo-selector[data-weapon-id="${bow.id}"]`));
        assert.ok([...sel.options].some(o => o.value === arrows.id), "the arrows are offered");
        sel.value = arrows.id;
        sel.dispatchEvent(new Event("change", { bubbles: true }));
        await waitFor(() => bow.system.ammo.selectedAmmoId === arrows.id);
        assert.equal(bow.system.ammo.selectedAmmoId, arrows.id);
        // The weapon update re-renders the sheet; the new selector shows the choice.
        await waitFor(() => sheet.element.querySelector(`select.ammo-selector[data-weapon-id="${bow.id}"]`)?.value === arrows.id);
      } finally { await closeSheet(actor); }
    });

    // Fails if: collapsing a charm group stops being remembered, or a re-render forgets it
    // (or re-opening stops clearing the memory).
    it("[SHEET-CHARACT-03] a collapsed charm group stays collapsed across re-renders", async () => {
      const actor = await createTempCharacter({ name: "Q-CA-Collapse" });
      await createTempItem(actor, { name: "Q Group Charm", type: "charm", system: { ability: "melee" } });
      try {
        const sheet = await openSheet(actor);
        const details = await waitFor(() => sheet.element.querySelector("details.charm-group[data-group-key='charm:melee']"));
        assert.isTrue(details.open, "groups start open");
        details.open = false;                         // fires a native toggle event
        await waitFor(() => sheet._collapsedGroups.has("charm:melee"));

        await sheet.render(true);               // resolves after the part is re-rendered
        const fresh = sheet.element.querySelector("details.charm-group[data-group-key='charm:melee']");
        assert.isFalse(fresh.hasAttribute("open"), "the group is still collapsed after the render");

        fresh.open = true;
        await waitFor(() => !sheet._collapsedGroups.has("charm:melee"));
      } finally { await closeSheet(actor); }
    });

    // Fails if: clicking a dot inside an item row writes to the actor instead of the item.
    it("[SHEET-CHARACT-04] a dot click inside a background row updates that background item", async () => {
      const actor = await createTempCharacter({ name: "Q-CA-BgDot" });
      const bg = await createTempItem(actor, { name: "Q Allies", type: "background", system: { value: 1 } });
      try {
        const sheet = await openSheet(actor);
        const dot = await waitFor(() =>
          sheet.element.querySelector(`.item-row[data-item-id="${bg.id}"] .dot-rating .dot[data-value="4"]`));
        dot.click();
        await waitFor(() => bg.system.value === 4);
        assert.equal(bg.system.value, 4, "the background rating followed the clicked dot");
      } finally { await closeSheet(actor); }
    });

    // Fails if: craft variant dots stop writing the variant's value (null-then-set array
    // update), or the update loses the variant's name.
    it("[SHEET-CHARACT-05] a craft variant dot click updates that variant's value and keeps its name", async () => {
      const actor = await createTempCharacter({ name: "Q-CA-CraftDot" });
      await actor.update({
        "system.abilities.craft.value": 1,
        "system.abilities.craft.variants": [{ name: "Weapons", value: 1 }]
      });
      try {
        const sheet = await openSheet(actor);
        const dot = await waitFor(() => sheet.element.querySelector(
          ".dot-rating[data-name='system.abilities.craft.variants.0.value'] .dot[data-value='3']"));
        dot.click();
        await waitFor(() => actor.system.abilities.craft.variants?.[0]?.value === 3);
        assert.equal(actor.system.abilities.craft.variants.length, 1, "still one variant");
        assert.equal(actor.system.abilities.craft.variants[0].value, 3);
        assert.equal(actor.system.abilities.craft.variants[0].name, "Weapons", "variant name preserved");
      } finally { await closeSheet(actor); }
    });

    // Fails if: specialty dots stop writing the specialty's value, or lose its name.
    it("[SHEET-CHARACT-06] a specialty dot click updates that specialty's value and keeps its name", async () => {
      const actor = await createTempCharacter({ name: "Q-CA-SpecDot" });
      await actor.update({ "system.abilities.melee.specialties": [{ name: "Swords", value: 1 }] });
      try {
        const sheet = await openSheet(actor);
        const dot = await waitFor(() => sheet.element.querySelector(
          ".dot-rating[data-name='system.abilities.melee.specialties.0.value'] .dot[data-value='3']"));
        dot.click();
        await waitFor(() => actor.system.abilities.melee.specialties?.[0]?.value === 3);
        assert.equal(actor.system.abilities.melee.specialties.length, 1);
        assert.equal(actor.system.abilities.melee.specialties[0].value, 3);
        assert.equal(actor.system.abilities.melee.specialties[0].name, "Swords", "specialty name preserved");
      } finally { await closeSheet(actor); }
    });

    // Fails if: the Heart's Blood "Active form" select stops writing activeFormId (setActiveForm
    // read from a select), or choosing the human shape stops clearing it.
    it("[SHEET-CHARACT-07] the Active Form select sets and clears the Lunar's active form", async () => {
      const actor = await createTempCharacter({ name: "Q-CA-Form" });
      await actor.update({ "system.exaltType": "lunar" });
      const form = await createTempItem(actor, { name: "Q Wolf", type: "form", system: { formType: "animal" } });
      const selector = "select[data-action='setActiveForm']";
      try {
        const sheet = await openSheet(actor);
        let sel = await waitFor(() => sheet.element.querySelector(selector));
        sel.value = form.id;
        sel.click();                                   // the action handler listens for clicks
        await waitFor(() => actor.system.splat.lunar.activeFormId === form.id);
        await waitFor(() => sheet.element.querySelector(selector)?.value === form.id);

        sel = sheet.element.querySelector(selector);
        sel.value = "";
        sel.click();
        await waitFor(() => actor.system.splat.lunar.activeFormId === "");
        assert.equal(actor.system.splat.lunar.activeFormId, "", "human shape clears the active form");
      } finally { await closeSheet(actor); }
    });
  });

  describe("Character sheet — Greater Sign helper edge cases", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    // Fails if: activation proceeds with fewer than 10 peripheral motes (no spend, no active
    // effect, no chat card), or stops warning the player.
    it("[SHEET-CHARACT-08] activating a Greater Sign with fewer than 10 peripheral motes warns and changes nothing", async () => {
      const { _activateGreaterSign } = await import(SHEET_MODULE);
      const actor = await createTempCharacter({ name: "Q-CA-SignPoor" });
      await actor.update({ "system.exaltType": "sidereal", "system.motes.peripheral.value": 5 });
      const sign = await createTempItem(actor, {
        name: "Q Poor Sign", type: "animapower", system: { isGreaterSign: true, caste: "journeys", exaltType: "sidereal" }
      });
      const warnings = stubNotify("warn");
      const msgsBefore = game.messages.size;

      const result = await _activateGreaterSign(actor, sign);

      assert.isFalse(result, "activation is refused");
      assert.equal(warnings.length, 1, "one warning was shown");
      assert.equal(warnings[0][0], game.i18n.localize("EX2E.GreaterSignInsufficientMotes"));
      assert.isFalse(sign.system.active, "the sign stays inactive");
      assert.equal(actor.effects.size, 0, "no cost effect was created");
      assert.equal(game.messages.size, msgsBefore, "no chat card was posted");
    });

    // Fails if: deactivating a sign that has no pending-cost effect stops switching it off, or
    // stops logging the warning.
    it("[SHEET-CHARACT-09] deactivating a Greater Sign without a cost effect still switches it off", async () => {
      const { _deactivateGreaterSign } = await import(SHEET_MODULE);
      const actor = await createTempCharacter({ name: "Q-CA-SignOff" });
      const sign = await createTempItem(actor, {
        name: "Q Active Sign", type: "animapower",
        system: { isGreaterSign: true, caste: "journeys", exaltType: "sidereal", active: true }
      });
      assert.isTrue(sign.system.active, "precondition: sign starts active");
      const logged = [];
      const origWarn = console.warn;
      console.warn = (...args) => { logged.push(args.join(" ")); };
      cleanupOnAfter(() => { console.warn = origWarn; });

      await _deactivateGreaterSign(actor, sign);
      await waitFor(() => sign.system.active === false);

      assert.isFalse(sign.system.active);
      assert.isTrue(logged.some(m => m.includes("no pending cost AE")), "the missing-effect warning is logged");
      assert.equal(actor.effects.size, 0);
    });
  });
}
