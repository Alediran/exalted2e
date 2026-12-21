import { assertTestWorld }        from "../_helpers/world.mjs";
import { sweep, register }        from "../_helpers/cleanup.mjs";
import { createTempCharacter }    from "../_helpers/actors.mjs";
import { stubDialogV2 }           from "../_helpers/stubs.mjs";
import { stubPurchaseConfirm }     from "../_helpers/dialogs.mjs";
import { waitFor }                from "../_helpers/wait.mjs";
import { CharmTreeDialog }        from "../../../module/apps/charm-tree-dialog.mjs";

const DIALOG_ID = "ex2e-charm-tree";

/**
 * Open the charm tree dialog. The dialog has a fixed id, so close any older one and wait until
 * it is gone before opening (Foundry skips a render while the same id is still registered).
 */
async function openTreeDialog(options) {
  const existing = foundry.applications.instances.get(DIALOG_ID);
  if (existing) {
    try { await existing.close(); } catch (_) { /* already closing */ }
    await waitFor(() => !foundry.applications.instances.get(DIALOG_ID), { timeoutMs: 10000 });
  }
  return CharmTreeDialog.open(options);
}

/** Two linked world charms (A, then B requiring A) for solar/melee, unique names and uids. */
async function createWorldCharms(extraA = {}) {
  const tag = foundry.utils.randomID(6);
  const uidA = `quench.melee.a-${tag}`;
  const uidB = `quench.melee.b-${tag}`;
  const base = { exaltType: "solar", ability: "melee", essence: 1, minAbility: 1 };
  const charmA = register(await Item.create({
    name: `Quench Act A ${tag}`, type: "charm", system: { ...base, charmUid: uidA, prereqGroups: [], ...extraA }
  }));
  const charmB = register(await Item.create({
    name: `Quench Act B ${tag}`, type: "charm",
    system: { ...base, charmUid: uidB, prereqGroups: [{ alternatives: [{ type: "charm", charmUid: uidA }] }] }
  }));
  return { charmA, charmB, uidA, uidB };
}

/** Untick the two pack sources with the real checkboxes so only world items load. */
function turnPacksOff(dialog) {
  for (const name of ["sourceSystemPack", "sourceWorldPacks"]) {
    const box = dialog.element.querySelector(`input[name="${name}"]`);
    box.checked = false;
    box.dispatchEvent(new Event("change", { bubbles: true }));
  }
}

export function registerCharmTreeDialogActions(context) {
  const { describe, it, before, afterEach, assert } = context;

  describe("CharmTreeDialog actions", function () {
    let dialog = null;
    before(assertTestWorld);
    afterEach(async function () {
      if (dialog) { try { await dialog.close(); } catch (_) { /* ignore */ } dialog = null; }
      await sweep();
    });

    // Fails if: changing the exalt type select stops resetting the group and re-rendering the group choices for that type.
    it("[UI-CHARMTREEACT-01] changing the exalt type select re-renders group choices (Lunar: attributes)", async function () {
      this.timeout(30000);
      dialog = await openTreeDialog({ exaltType: "solar", groupKey: "melee" });
      await waitFor(() => dialog.element?.querySelector('select[name="exaltType"]')?.value === "solar", { timeoutMs: 15000 });
      turnPacksOff(dialog);
      const select = dialog.element.querySelector('select[name="exaltType"]');
      select.value = "lunar";
      select.dispatchEvent(new Event("change", { bubbles: true }));
      await waitFor(() => !!dialog.element?.querySelector('select[name="groupKey"] option[value="dexterity"]'), { timeoutMs: 15000 });
      const keys = [...dialog.element.querySelectorAll('select[name="groupKey"] option')].map(o => o.value);
      assert.include(keys, "strength", "attribute keys offered for Lunars");
      assert.notInclude(keys, "melee", "ability keys no longer offered");
      assert.equal(dialog.element.querySelector('select[name="exaltType"]').value, "lunar");
    });

    // Fails if: changing the group select stops loading the tree for that group (the empty state shows when no source has charms).
    it("[UI-CHARMTREEACT-02] changing the group select with no matching charms shows the empty state", async function () {
      this.timeout(30000);
      dialog = await openTreeDialog({ exaltType: "solar", groupKey: "melee" });
      await waitFor(() => dialog.element?.querySelector('select[name="groupKey"]')?.value === "melee", { timeoutMs: 15000 });
      turnPacksOff(dialog);
      const group = dialog.element.querySelector('select[name="groupKey"]');
      group.value = [...group.options].map(o => o.value).find(v => v && v !== "melee");
      group.dispatchEvent(new Event("change", { bubbles: true }));
      await waitFor(() => !!dialog.element.querySelector(".charm-tree-empty"), { timeoutMs: 15000 });
      assert.ok(dialog.element.querySelector(".charm-tree-empty").textContent.trim().length > 0, "empty-state message shown");
      assert.equal(dialog.element.querySelectorAll("[data-node-id]").length, 0, "no tree nodes");
    });

    // Fails if: the Martial Arts group list stops being built from world charms grouped by style tier (with an Other group).
    it("[UI-CHARMTREEACT-03] Martial Arts group options come from world charms, grouped by tier", async function () {
      this.timeout(30000);
      const tag = foundry.utils.randomID(5);
      const styled = { exaltType: "martialarts", ability: "martialarts", essence: 1, minAbility: 1, prereqGroups: [] };
      register(await Item.create({ name: "Quench MA 1", type: "charm", system: { ...styled, charmUid: `quench.ma.1-${tag}`, martialArtsStyleName: `Quench Celestial ${tag}`, martialArtsTier: "celestial" } }));
      register(await Item.create({ name: "Quench MA 2", type: "charm", system: { ...styled, charmUid: `quench.ma.2-${tag}`, martialArtsStyleName: `Quench Odd ${tag}`, martialArtsTier: "" } }));
      dialog = await openTreeDialog({ exaltType: "martialarts" });
      await waitFor(() => dialog.element?.querySelector('select[name="groupKey"] optgroup'), { timeoutMs: 20000 });
      const groups = [...dialog.element.querySelectorAll('select[name="groupKey"] optgroup')];
      const celestial = groups.find(g => g.label === "Celestial");
      const other = groups.find(g => g.label === "Other");
      assert.ok(celestial, "Celestial optgroup");
      assert.ok([...celestial.querySelectorAll("option")].some(o => o.value === `Quench Celestial ${tag}`), "style listed under its tier");
      assert.ok(other, "Other optgroup");
      assert.ok([...other.querySelectorAll("option")].some(o => o.value === `Quench Odd ${tag}`), "tier-less style listed under Other");
    });

    // Fails if: clicking a charm card stops opening that charm's sheet.
    it("[UI-CHARMTREEACT-04] clicking a tree card opens the charm sheet", async function () {
      this.timeout(30000);
      const { charmA } = await createWorldCharms();
      dialog = await openTreeDialog({ exaltType: "solar", groupKey: "melee" });
      await waitFor(() => !!dialog.element?.querySelector('input[name="sourceSystemPack"]'), { timeoutMs: 15000 });
      turnPacksOff(dialog);
      await waitFor(() => dialog.element.querySelectorAll(".charm-tree-card").length === 2, { timeoutMs: 15000 });
      const card = [...dialog.element.querySelectorAll(".charm-tree-card")]
        .find(c => c.textContent.includes(charmA.name));
      assert.ok(card, "card for charm A rendered");
      try {
        card.click();
        await waitFor(() => charmA.sheet?.rendered === true, { timeoutMs: 10000 });
        assert.equal(charmA.sheet.rendered, true, "charm sheet opened");
      } finally {
        try { await charmA.sheet?.close(); } catch (_) { /* ignore */ }
      }
    });

    // Fails if: the Learn button stops copying the world charm onto the actor, or the tree stops reloading the card as owned.
    it("[UI-CHARMTREEACT-05] Learn copies the charm to the actor and the card is no longer learnable", async function () {
      this.timeout(30000);
      const actor = await createTempCharacter({ name: "Q-CTA-Learner", abilities: { melee: 3 } });
      await actor.update({ "system.essence.value": 2 });
      const { charmA, uidA } = await createWorldCharms();
      dialog = await openTreeDialog({ actor, exaltType: "solar", groupKey: "melee" });
      await waitFor(() => !!dialog.element?.querySelector('input[name="sourceSystemPack"]'), { timeoutMs: 15000 });
      turnPacksOff(dialog);
      const cardOf = () => [...dialog.element.querySelectorAll(".charm-tree-card")].find(c => c.textContent.includes(charmA.name));
      await waitFor(() => cardOf()?.querySelector(".charm-tree-card__learn-btn"), { timeoutMs: 15000 });
      cardOf().querySelector(".charm-tree-card__learn-btn").click();
      await waitFor(() => actor.items.some(i => i.type === "charm" && i.system.charmUid === uidA), { timeoutMs: 10000 });
      assert.ok(actor.items.some(i => i.type === "charm" && i.system.charmUid === uidA), "charm copied to the actor");
      await waitFor(() => !cardOf()?.querySelector(".charm-tree-card__learn-btn"), { timeoutMs: 15000 });
      assert.notOk(cardOf()?.querySelector(".charm-tree-card__learn-btn"), "owned card has no Learn button");
    });

    // Fails if: a purchase-locked actor stops being asked to confirm the XP cost, or a decline still copies the charm / logs XP.
    it("[UI-CHARMTREEACT-06] purchase-locked Learn: declining the XP confirm keeps the charm off the actor, accepting logs the XP", async function () {
      this.timeout(30000);
      const actor = await createTempCharacter({ name: "Q-CTA-Buyer", abilities: { melee: 3 } });
      await actor.update({ "system.essence.value": 2 });
      await actor.update({ "system.purchaseLocked": true });
      const { charmA, uidA } = await createWorldCharms({ purchaseXp: 5 });
      const queue = await stubPurchaseConfirm([null, { xpCost: 5, note: "tree" }]);
      dialog = await openTreeDialog({ actor, exaltType: "solar", groupKey: "melee" });
      await waitFor(() => !!dialog.element?.querySelector('input[name="sourceSystemPack"]'), { timeoutMs: 15000 });
      turnPacksOff(dialog);
      const learnBtn = () => [...dialog.element.querySelectorAll(".charm-tree-card")]
        .find(c => c.textContent.includes(charmA.name))?.querySelector(".charm-tree-card__learn-btn");
      await waitFor(learnBtn, { timeoutMs: 15000 });
      learnBtn().click();
      await waitFor(() => queue.length === 1, { timeoutMs: 5000 });
      await new Promise(r => setTimeout(r, 200));
      assert.notOk(actor.items.some(i => i.system?.charmUid === uidA), "declined: charm not copied");
      assert.equal(actor.system.purchaseLog.length, 0, "declined: nothing logged");
      learnBtn().click();
      await waitFor(() => actor.items.some(i => i.system?.charmUid === uidA), { timeoutMs: 10000 });
      await waitFor(() => actor.system.purchaseLog.length === 1, { timeoutMs: 10000 });
      const entry = actor.system.purchaseLog[0];
      assert.equal(entry.xpCost, 5);
      assert.equal(entry.traitPath, "item:charm");
    });
  });
}
