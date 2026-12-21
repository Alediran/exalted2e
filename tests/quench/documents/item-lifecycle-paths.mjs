import { assertTestWorld }       from "../_helpers/world.mjs";
import { sweep, register, cleanupOnAfter } from "../_helpers/cleanup.mjs";
import { createTempCharacter }   from "../_helpers/actors.mjs";
import { createTempCharm }       from "../_helpers/charms.mjs";
import { createTempItem }        from "../_helpers/items.mjs";
import { createTempWeapon }      from "../_helpers/weapons.mjs";
import { stubPurchaseConfirm }   from "../_helpers/dialogs.mjs";
import { deleteNewMessages, waitFor } from "../_helpers/wait.mjs";
import { stubNotify, stubDialogV2, createFlagEffect } from "../_helpers/stubs.mjs";
import { settlePendingItemHooks } from "../../../module/documents/item.mjs";

const sleep = ms => new Promise(r => setTimeout(r, ms));

/** Character with Essence 5 and both mote pools filled to their derived maximum. */
async function filledActor(name) {
  const actor = await createTempCharacter({ name });
  await actor.update({ "system.essence.value": 5 });
  await actor.update({
    "system.motes.peripheral.value": actor.system.motes.peripheral.max,
    "system.motes.personal.value":   actor.system.motes.personal.max
  });
  return actor;
}

/** Make game.packs offer one fake Item pack: `filter(...)` (merged/echo grants) sees only it. */
function stubItemPackFilter(docsById) {
  const calls = [];
  const pack = {
    documentName: "Item",
    getDocument: async id => {
      calls.push(id);
      const data = docsById[id];
      return data ? { toObject: () => foundry.utils.deepClone(data) } : null;
    }
  };
  game.packs.filter = fn => [pack].filter(fn);
  cleanupOnAfter(() => { delete game.packs.filter; });
  return calls;
}

/** Make `for (const pack of game.packs)` yield one fake pack first (Martial Arts style lookup). */
function stubStylePack(styleName, styleData) {
  const pack = {
    documentName: "Item",
    getIndex: async () => [{ _id: "quenchstyle0001", type: "martialartsstyle", name: styleName }],
    getDocument: async () => ({ toObject: () => foundry.utils.deepClone(styleData) })
  };
  const real = game.packs[Symbol.iterator].bind(game.packs);
  Object.defineProperty(game.packs, Symbol.iterator, {
    configurable: true,
    value: function* () { yield pack; yield* real(); }
  });
  cleanupOnAfter(() => { delete game.packs[Symbol.iterator]; });
}

export function registerItemLifecyclePaths(context) {
  const { describe, it, before, afterEach, assert } = context;

  let messageIds;
  const hooks = () => {
    before(() => { assertTestWorld(); messageIds = new Set(game.messages.map(m => m.id)); });
    afterEach(async () => {
      await settlePendingItemHooks();
      await sweep();
      await deleteNewMessages(messageIds);
    });
  };

  // ── Attunement pool choice (ExaltedItem#_preUpdate) ──────────────────────

  describe("artifact attunement: pool choice", function () {
    hooks();

    // Fails if: a fresh attune with both pools funded stops asking which pool pays, or ignores the answer.
    it("[DOC-ITEMLIFE-01] fresh attune with both pools funded asks, then commits from the chosen pool", async function () {
      const actor = await filledActor("Lifecycle Attune Pick Actor");
      const periBefore = actor.system.motes.peripheral.value;
      const persBefore = actor.system.motes.personal.value;
      const item = await createTempWeapon(actor, { artifact: true, attuned: false, attunementCost: 4 });
      const { calls } = stubDialogV2("prompt", ["personal"]);

      await item.update({ "system.attuned": true });

      assert.equal(calls.length, 1, "pool dialog opened once");
      assert.include(calls[0].content, 'value="peripheral"');
      assert.include(calls[0].content, 'value="personal"');
      assert.equal(actor.system.motes.personal.value, persBefore - 4, "4 motes committed from personal");
      assert.equal(actor.system.motes.peripheral.value, periBefore, "peripheral untouched");
      assert.equal(item.getFlag("exalted2e", "attunePool"), "personal", "chosen pool remembered for un-attune");
      assert.isTrue(item.system.attuned);
    });

    // Fails if: cancelling the pool dialog stops cancelling the attune (flag flipped or motes taken anyway).
    it("[DOC-ITEMLIFE-02] cancelling the pool dialog leaves the artifact un-attuned and the pools untouched", async function () {
      const actor = await filledActor("Lifecycle Attune Cancel Actor");
      const periBefore = actor.system.motes.peripheral.value;
      const persBefore = actor.system.motes.personal.value;
      const item = await createTempWeapon(actor, { artifact: true, attuned: false, attunementCost: 4 });
      stubDialogV2("prompt", [null]);

      await item.update({ "system.attuned": true });

      assert.isFalse(item.system.attuned, "still un-attuned");
      assert.equal(actor.system.motes.peripheral.value, periBefore);
      assert.equal(actor.system.motes.personal.value, persBefore);
    });

    // Fails if: an actor with only personal motes left stops auto-selecting the personal pool, or opens the dialog anyway.
    it("[DOC-ITEMLIFE-03] with an empty peripheral pool the attune uses personal motes without asking", async function () {
      const actor = await filledActor("Lifecycle Attune Personal Actor");
      await actor.update({ "system.motes.peripheral.value": 0 });
      const persBefore = actor.system.motes.personal.value;
      const item = await createTempWeapon(actor, { artifact: true, attuned: false, attunementCost: 4 });
      const { calls } = stubDialogV2("prompt", []); // an unexpected dialog throws

      await item.update({ "system.attuned": true });

      assert.equal(calls.length, 0, "no dialog");
      assert.equal(actor.system.motes.personal.value, persBefore - 4);
      assert.equal(actor.system.motes.peripheral.value, 0);
      assert.equal(item.getFlag("exalted2e", "attunePool"), "personal");
    });
  });

  // ── Pick-an-option hooks ────────────────────────────────────────────────

  describe("charm option pickers on drop", function () {
    hooks();

    // Fails if: dropping a multi-option health-grant charm stops asking which option applies, or the answer is not stored in selectedOption.
    it("[DOC-ITEMLIFE-04] a multi-option healthGrant charm asks which option applies and stores the choice", async function () {
      const actor = await createTempCharacter({ name: "Lifecycle HG Actor" });
      const { calls } = stubDialogV2("wait", [1]);

      const charm = await createTempCharm(actor, {
        name: "HG Picker Charm", charmType: "simple", duration: "oneScene", cost: { formula: "—" },
        healthGrant: { enabled: true, options: [{ label: "Option A", zero: 1 }, { label: "Option B", one: 2 }] }
      });

      await waitFor(() => charm.system.healthGrant.selectedOption === 1);
      assert.equal(calls.length, 1);
      assert.include(calls[0].content, "Option A");
      assert.include(calls[0].content, "Option B");
    });

    // Fails if: dismissing the health-grant picker stops leaving selectedOption at its default.
    it("[DOC-ITEMLIFE-05] dismissing the healthGrant picker keeps the default option", async function () {
      const actor = await createTempCharacter({ name: "Lifecycle HG Dismiss Actor" });
      const { calls } = stubDialogV2("wait", [null]);

      const charm = await createTempCharm(actor, {
        name: "HG Dismiss Charm", charmType: "simple", duration: "oneScene", cost: { formula: "—" },
        healthGrant: { enabled: true, options: [{ label: "Option A", zero: 1 }, { label: "Option B", one: 2 }] }
      });

      await waitFor(() => calls.length === 1);
      await sleep(150); // give an (incorrect) follow-up write time to land
      assert.equal(charm.system.healthGrant.selectedOption, 0);
    });

    // Fails if: a multi-option soak charm stops asking which configuration applies, or the answer is not stored in selectedOption.
    it("[DOC-ITEMLIFE-06] a multi-option soakBonus charm asks which configuration applies and stores the choice", async function () {
      const actor = await createTempCharacter({ name: "Lifecycle Soak Actor" });
      const { calls } = stubDialogV2("wait", [1]);

      const charm = await createTempCharm(actor, {
        name: "Soak Picker Charm", charmType: "simple", duration: "oneScene", cost: { formula: "—" },
        soakBonus: { enabled: true, options: [{ label: "Armor A", bashing: 1 }, { label: "Armor B", lethal: 2, hardnessAdd: 1 }] }
      });

      await waitFor(() => charm.system.soakBonus.selectedOption === 1);
      assert.equal(calls.length, 1);
      assert.include(calls[0].content, "Armor A");
      assert.include(calls[0].content, "Armor B");
      assert.include(calls[0].content, "+1 Hardness", "option rows describe the hardness bonus");
    });
  });

  // ── Create gates and grants ─────────────────────────────────────────────

  describe("item creation hooks", function () {
    hooks();

    // Fails if: a spell can be added to an actor without the initiation for its tradition and circle, or the warning stops naming the spell.
    it("[DOC-ITEMLIFE-07] a spell is refused without the matching initiation and accepted with it", async function () {
      const actor = await createTempCharacter({ name: "Lifecycle Spell Actor" });
      const warns = stubNotify("warn");
      const data = { name: "Quench Fireball", type: "spell", system: { tradition: "sorcery", circle: 2 } };

      const refused = await actor.createEmbeddedDocuments("Item", [data]);

      assert.equal(refused.length, 0, "creation cancelled");
      assert.isFalse(actor.items.some(i => i.name === "Quench Fireball"));
      assert.equal(warns.length, 1);
      assert.equal(warns[0][0], game.i18n.format("EX2E.SpellInitiationRequired", {
        name: "Quench Fireball", tradition: game.i18n.localize("EX2E.TraditionSorcery"), circle: 2
      }));

      await actor.update({ "system.sorcery.initiation": 2 });
      const [created] = await actor.createEmbeddedDocuments("Item", [data]);
      assert.ok(created, "accepted once initiated");
    });

    // Fails if: dropping a Stackable charm the actor already owns stops bumping the owned copy's stackCount instead of cloning it.
    it("[DOC-ITEMLIFE-08] a duplicate Stackable charm increments the owned copy instead of being added", async function () {
      const actor = await createTempCharacter({ name: "Lifecycle Stack Actor" });
      const owned = await createTempCharm(actor, {
        name: "Quench Stacker", charmType: "simple", duration: "oneScene", cost: { formula: "—" },
        keywords: ["Stackable"], charmUid: "QUENCH-STACK-UID"
      });
      const count = actor.items.size;

      const created = await actor.createEmbeddedDocuments("Item", [{
        name: "Quench Stacker", type: "charm",
        system: { keywords: ["Stackable"], charmUid: "QUENCH-STACK-UID", duration: "oneScene" }
      }]);

      assert.equal(created.length, 0, "no new item");
      assert.equal(actor.items.size, count, "item count unchanged");
      await waitFor(() => owned.system.stackCount === 1);
    });

    // Fails if: adding a charm with mergedIds stops granting each missing merged sibling found in a pack, or re-grants a sibling the actor owns.
    it("[DOC-ITEMLIFE-09] a charm with mergedIds grants the missing sibling once, never a second copy", async function () {
      const actor = await createTempCharacter({ name: "Lifecycle Merged Actor" });
      const calls = stubItemPackFilter({
        "QUENCH-MERGED-B": { name: "Merged Sibling", type: "charm", system: { charmUid: "QUENCH-MERGED-B", duration: "instant" } }
      });

      await createTempCharm(actor, { name: "Merged Lead", mergedIds: ["QUENCH-MERGED-B"], cost: { formula: "—" } });
      await waitFor(() => actor.items.some(i => i.type === "charm" && i.system.charmUid === "QUENCH-MERGED-B"));
      assert.deepEqual(calls, ["QUENCH-MERGED-B"], "the pack was asked for the sibling once");

      await createTempCharm(actor, { name: "Merged Lead Two", mergedIds: ["QUENCH-MERGED-B"], cost: { formula: "—" } });
      await sleep(250);
      assert.equal(actor.items.filter(i => i.system?.charmUid === "QUENCH-MERGED-B").length, 1, "still one sibling");
      assert.equal(calls.length, 1, "owned sibling is not looked up again");
    });

    // Fails if: adding a charm with an echoId stops granting its paired Echo variant, or grants it when the actor already owns it.
    it("[DOC-ITEMLIFE-10] a charm with an echoId grants its Echo pair once", async function () {
      const actor = await createTempCharacter({ name: "Lifecycle Echo Actor" });
      const calls = stubItemPackFilter({
        "QUENCH-ECHO-W": { name: "Waking Echo", type: "charm", system: { charmUid: "QUENCH-ECHO-W", duration: "instant" } }
      });

      await createTempCharm(actor, { name: "Dreaming Echo", echoId: "QUENCH-ECHO-W", cost: { formula: "—" } });
      await waitFor(() => actor.items.some(i => i.system?.charmUid === "QUENCH-ECHO-W"));
      assert.deepEqual(calls, ["QUENCH-ECHO-W"]);

      await createTempCharm(actor, { name: "Dreaming Echo Two", echoId: "QUENCH-ECHO-W", cost: { formula: "—" } });
      await sleep(250);
      assert.equal(actor.items.filter(i => i.system?.charmUid === "QUENCH-ECHO-W").length, 1);
      assert.equal(calls.length, 1, "owned echo is not looked up again");
    });

    // Fails if: a Martial Arts charm stops copying the style item from a compendium that has it (falls back to a blank style instead).
    it("[DOC-ITEMLIFE-11] a Martial Arts charm adds the style item copied from a pack when one exists", async function () {
      const actor = await createTempCharacter({ name: "Lifecycle Style Actor" });
      stubStylePack("Quench Pack Style", {
        _id: "quenchstyle0001", name: "Quench Pack Style", type: "martialartsstyle",
        system: { tier: "terrestrial" }, flags: { exalted2e: { quenchFromPack: true } }
      });

      await createTempCharm(actor, {
        name: "Quench Style Charm", ability: "martialarts", martialArtsStyleName: "Quench Pack Style",
        cost: { formula: "—" }
      });

      const style = await waitFor(() => actor.items.find(i => i.type === "martialartsstyle" && i.name === "Quench Pack Style"));
      assert.isTrue(style.getFlag("exalted2e", "quenchFromPack"), "style data came from the pack copy");
      assert.equal(actor.items.filter(i => i.type === "martialartsstyle").length, 1);
    });
  });

  // ── Purchase mode on item add / delete ──────────────────────────────────

  describe("purchase mode: adding and deleting items", function () {
    hooks();

    async function lockedActor(name) {
      const actor = await createTempCharacter({ name });
      await actor.update({ "system.experience.value": 30, "system.experience.total": 30 });
      await actor.update({ "system.purchaseLocked": true });
      return actor;
    }

    // Fails if: confirming the purchase dialog for an added charm stops logging the purchase, deducting its XP, or clearing the pending flag.
    it("[DOC-ITEMLIFE-12] adding a charm to a locked actor and confirming logs the purchase and deducts XP", async function () {
      const actor = await lockedActor("Lifecycle Purchase Actor");
      await stubPurchaseConfirm([{ xpCost: 5, note: "quench note" }]);

      const charm = await createTempCharm(actor, { name: "Bought Charm", cost: { formula: "—" } });

      await waitFor(() => !charm.getFlag("exalted2e", "pendingPurchaseConfirm"));
      const log = actor.system.purchaseLog;
      assert.equal(log.length, 1, "one log entry");
      assert.equal(log[0].xpCost, 5);
      assert.equal(log[0].note, "quench note");
      assert.equal(log[0].traitPath, "item:charm");
      assert.equal(actor.system.experience.value, 25, "30 - 5 XP");
      assert.ok(actor.items.get(charm.id), "charm kept");
    });

    // Fails if: cancelling the purchase dialog still creates the item (even briefly), or still logs/deducts XP.
    it("[DOC-ITEMLIFE-13] cancelling the purchase dialog removes the added charm and spends nothing", async function () {
      const actor = await lockedActor("Lifecycle Purchase Cancel Actor");
      await stubPurchaseConfirm([null]);

      const created = await actor.createEmbeddedDocuments("Item", [{
        name: "Refused Charm", type: "charm", system: { cost: { formula: "—" } }
      }]);

      assert.equal(created.length, 0, "a declined charm is never created");
      assert.notOk(actor.items.some(i => i.name === "Refused Charm"), "never on the actor");
      assert.equal(actor.system.purchaseLog.length, 0, "no log entry");
      assert.equal(actor.system.experience.value, 30, "XP untouched");
    });

    // Fails if: a locked actor's purchased charm can be deleted, or an item still awaiting purchase confirmation can no longer be deleted.
    it("[DOC-ITEMLIFE-14] a locked actor cannot delete a purchased charm unless it is still pending confirmation", async function () {
      const actor = await createTempCharacter({ name: "Lifecycle Lock Delete Actor" });
      const charm = await createTempCharm(actor, { name: "Locked Charm", cost: { formula: "—" } });
      await actor.update({ "system.purchaseLocked": true });
      const warns = stubNotify("warn");

      await charm.delete();

      assert.ok(actor.items.get(charm.id), "charm still present");
      assert.equal(warns.length, 1);
      assert.equal(warns[0][0], game.i18n.format("EX2E.PurchaseLockedItemDelete", { item: charm.name }));

      await charm.setFlag("exalted2e", "pendingPurchaseConfirm", true);
      await charm.delete();
      assert.isUndefined(actor.items.get(charm.id), "a pending item can be deleted");
    });
  });

  // ── GM-only removal ─────────────────────────────────────────────────────

  describe("gmOnlyRemoval protection", function () {
    hooks();

    async function playerUser() {
      const user = await User.create({ name: "Quench Player", role: CONST.USER_ROLES.PLAYER });
      register(user);
      return user;
    }

    // Fails if: a non-GM user can delete an effect flagged gmOnlyRemoval, or the GM is blocked from it.
    it("[DOC-ITEMLIFE-15] the preDeleteActiveEffect gate vetoes a player, warns, and lets the GM through", async function () {
      const actor = await createTempCharacter({ name: "Lifecycle GMOnly AE Actor" });
      const ae = await createFlagEffect(actor, "Protected Flaw", { gmOnlyRemoval: true });
      const player = await playerUser();
      const warns = stubNotify("warn");

      const asPlayer = Hooks.call("preDeleteActiveEffect", ae, {}, player.id);
      assert.strictEqual(asPlayer, false, "player delete is vetoed");
      assert.equal(warns.length, 1);
      assert.equal(warns[0][0], game.i18n.localize("EX2E.EffectGMOnlyRemoval"));
      assert.ok(actor.effects.get(ae.id), "effect untouched");

      const asGm = Hooks.call("preDeleteActiveEffect", ae, {}, game.user.id);
      assert.notStrictEqual(asGm, false, "GM delete is not vetoed");
    });

    // Fails if: a non-GM user can delete an item flagged gmOnlyRemoval, or the GM cannot.
    it("[DOC-ITEMLIFE-16] the preDeleteItem gate vetoes a player, warns, and lets the GM delete the item", async function () {
      const actor = await createTempCharacter({ name: "Lifecycle GMOnly Item Actor" });
      const item = await createTempItem(actor, {
        name: "Protected Flaw Item", type: "meritflaw", flags: { exalted2e: { gmOnlyRemoval: true } }
      });
      const player = await playerUser();
      const warns = stubNotify("warn");

      const asPlayer = Hooks.call("preDeleteItem", item, {}, player.id);
      assert.strictEqual(asPlayer, false, "player delete is vetoed");
      assert.equal(warns.length, 1);
      assert.equal(warns[0][0], game.i18n.localize("EX2E.ItemGMOnlyRemoval"));
      assert.ok(actor.items.get(item.id), "item untouched");

      await item.delete();
      assert.isUndefined(actor.items.get(item.id), "the GM can delete it");
    });
  });
}
