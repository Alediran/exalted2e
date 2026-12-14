// tests/quench/sheets/charm-controls.mjs
// Charm row controls on the character sheet: icon per state, disabled / aria-disabled,
// committed chip, and the activate button still toggles the charm.

import { register, sweep }       from "../_helpers/cleanup.mjs";
import { assertTestWorld }       from "../_helpers/world.mjs";
import { createTempCharacter }   from "../_helpers/actors.mjs";
import { createTempItem }        from "../_helpers/items.mjs";
import { waitFor }               from "../_helpers/wait.mjs";
import { openSheet, closeSheet } from "../_helpers/sheet-ui.mjs";

async function makeActor(name) {
  const actor = await createTempCharacter({ name });
  register(actor);
  await actor.update({ "system.exaltType": "solar" });
  await actor.update({ "system.motes.peripheral.value": actor.system.motes.peripheral.max });
  return actor;
}

const row = (sheet, id) => sheet.element.querySelector(`.item-row[data-item-id="${id}"], .submodule-row[data-item-id="${id}"]`);
const activateBtn = (sheet, id) => row(sheet, id)?.querySelector('[data-action="activateCharm"]');

export function registerCharmControls(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Charm row controls", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    // Fails if: a toggleable, instant or permanent charm stops showing its own icon, or a permanent
    // charm gets an activate button back.
    it("[SHEET-CHARMCTL-01] toggle, instant and permanent charms show their own icon", async () => {
      const actor = await makeActor("Q-CTL-Icons");
      const toggle  = await createTempItem(actor, { name: "Q Toggle",  type: "charm", system: { charmType: "reflexive", duration: "oneScene", cost: { formula: "" } } });
      const instant = await createTempItem(actor, { name: "Q Instant", type: "charm", system: { charmType: "simple",    duration: "instant",  cost: { formula: "" } } });
      const perm    = await createTempItem(actor, { name: "Q Perm",    type: "charm", system: { charmType: "permanent", duration: "permanent" } });
      const sheet = await openSheet(actor);
      try {
        await waitFor(() => !!activateBtn(sheet, toggle.id));
        assert.isOk(activateBtn(sheet, toggle.id).querySelector("i.fa-circle"), "toggle off shows the outline circle");
        assert.isOk(activateBtn(sheet, instant.id).querySelector("i.fa-wand-sparkles"), "instant shows the wand");
        assert.isNotOk(activateBtn(sheet, perm.id), "permanent has no activate button");
        assert.isOk(row(sheet, perm.id).querySelector(".charm-permanent-badge i.fa-infinity"), "permanent shows the infinity badge");
      } finally { await closeSheet(actor); }
    });

    // Fails if: clicking the activate button stops toggling system.active, or the on state loses
    // the fire icon / charm-power-on class.
    it("[SHEET-CHARMCTL-02] clicking the activate button toggles the charm; on shows the fire icon", async () => {
      const actor = await makeActor("Q-CTL-Click");
      const charm = await createTempItem(actor, { name: "Q Click", type: "charm", system: { charmType: "reflexive", duration: "oneScene", cost: { formula: "" } } });
      const sheet = await openSheet(actor);
      try {
        await waitFor(() => !!activateBtn(sheet, charm.id));
        activateBtn(sheet, charm.id).click();
        await waitFor(() => charm.system.active === true);
        await waitFor(() => !!activateBtn(sheet, charm.id)?.classList.contains("charm-power-on"));
        assert.isOk(activateBtn(sheet, charm.id).querySelector("i.fa-fire"), "on shows the fire icon");
      } finally { await closeSheet(actor); }
    });

    // Fails if: a submodule whose parent is not active stops being locked (lock icon plus disabled).
    it("[SHEET-CHARMCTL-03] an inactive submodule shows a disabled lock button", async () => {
      const actor  = await makeActor("Q-CTL-Locked");
      const parent = await createTempItem(actor, { name: "Q Parent", type: "charm", system: { charmType: "reflexive", duration: "oneScene" } });
      const sub    = await createTempItem(actor, { name: "Q Sub", type: "charm", system: { isSubmodule: true, charmType: "reflexive", duration: "oneScene" } });
      await sub.update({ "system.parentCharmId": parent.id });
      const sheet = await openSheet(actor);
      try {
        await waitFor(() => !!activateBtn(sheet, sub.id));
        const btn = activateBtn(sheet, sub.id);
        assert.isTrue(btn.disabled, "locked button is disabled");
        assert.isOk(btn.querySelector("i.fa-lock"), "lock icon");
      } finally { await closeSheet(actor); }
    });

    // Fails if: an unaffordable fixed-cost charm stops being aria-disabled, or a click on it still activates.
    it("[SHEET-CHARMCTL-04] an unaffordable charm is aria-disabled and a click does nothing", async () => {
      const actor = await makeActor("Q-CTL-Afford");
      await actor.update({ "system.motes.peripheral.value": 0, "system.motes.personal.value": 0 });
      const charm = await createTempItem(actor, { name: "Q Pricey", type: "charm", system: { charmType: "reflexive", duration: "oneScene", cost: { formula: "50m" } } });
      const sheet = await openSheet(actor);
      try {
        await waitFor(() => !!activateBtn(sheet, charm.id));
        const btn = activateBtn(sheet, charm.id);
        assert.equal(btn.getAttribute("aria-disabled"), "true");
        btn.click();
        await new Promise(r => setTimeout(r, 300));
        assert.isFalse(charm.system.active, "the click did not activate the charm");
      } finally { await closeSheet(actor); }
    });

    // Fails if: activating a long-duration charm no longer shows the committed motes chip on its row.
    it("[SHEET-CHARMCTL-05] a long-duration charm shows the committed chip while active", async () => {
      const actor = await makeActor("Q-CTL-Chip");
      const charm = await createTempItem(actor, { name: "Q Commit", type: "charm", system: { charmType: "reflexive", duration: "oneScene", cost: { formula: "4m" } } });
      const sheet = await openSheet(actor);
      try {
        await waitFor(() => !!activateBtn(sheet, charm.id));
        assert.isNotOk(row(sheet, charm.id).querySelector(".charm-commit-chip"), "no chip before activation");
        await charm.activateCharm({ skipChatCard: true });
        await waitFor(() => !!row(sheet, charm.id)?.querySelector(".charm-commit-chip"));
        assert.include(row(sheet, charm.id).querySelector(".charm-commit-chip").textContent, "4");
      } finally { await closeSheet(actor); }
    });
  });
}
