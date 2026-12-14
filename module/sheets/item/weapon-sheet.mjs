import { ex2ePrompt } from "../../apps/ex2e-dialog.mjs";
import { EX2E } from "../../config.mjs";
import { editImageAction } from "../_edit-image.mjs";
import { resolveNewDotValue } from "../../helpers/dot-rating.mjs";
import { buildSocketedSlots } from "../../helpers/equip-slots.mjs";
import { itemDescription } from "../../helpers/localize-description.mjs";
import { addUniqueTag, resolveWeaponTab, modeFieldVisibility } from "../../helpers/weapon-sheet-helpers.mjs";

const { ItemSheetV2, HandlebarsApplicationMixin } = (() => {
  const sheets = foundry.applications.sheets;
  const api    = foundry.applications.api;
  return { ItemSheetV2: sheets.ItemSheetV2, HandlebarsApplicationMixin: api.HandlebarsApplicationMixin };
})();

export class WeaponSheet extends HandlebarsApplicationMixin(ItemSheetV2) {

  tabGroups = { sheet: "tabModes" };

  static DEFAULT_OPTIONS = {
    classes:  ["exalted2e", "item", "weapon"],
    position: { width: 480, height: 620 },
    window: { resizable: true },
    form: { submitOnChange: true, closeOnSubmit: false },
    actions: {
      editImage:           editImageAction,
      addMode:             WeaponSheet.#onAddMode,
      removeMode:          WeaponSheet.#onRemoveMode,
      removeTag:           WeaponSheet.#onRemoveTag,
      socketHearthstone:   WeaponSheet.#onSocketHearthstone,
      unsocketHearthstone: WeaponSheet.#onUnsocketHearthstone
    }
  };

  get title() {
    return `${game.i18n.localize(this.item.name)}`;
  }

  static PARTS = {
    header:         { template: "systems/exalted2e/templates/item/weapon/header.hbs" },
    tabs:           { classes: ["tabs-right"], template: "systems/exalted2e/templates/item/weapon/tabs.hbs" },
    tabModes:       { template: "systems/exalted2e/templates/item/weapon/tab-modes.hbs",       scrollable: [""] },
    tabArtifact:    { template: "systems/exalted2e/templates/item/weapon/tab-artifact.hbs",    scrollable: [""] },
    tabDescription: { template: "systems/exalted2e/templates/item/weapon/tab-description.hbs", scrollable: [""] }
  };

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const item    = this.document;
    const sys     = item.system;

    this.tabGroups.sheet = resolveWeaponTab(this.tabGroups.sheet, !!sys.artifact);
    const active = this.tabGroups.sheet;
    const tab = (id, icon, key) => ({
      id, group: "sheet", icon, label: game.i18n.localize(key), cssClass: active === id ? "active" : ""
    });
    const tabs = {
      tabModes: tab("tabModes", "fa-solid fa-swords", "EX2E.TabModes"),
      ...(sys.artifact ? { tabArtifact: tab("tabArtifact", "fa-solid fa-gem", "EX2E.TabArtifact") } : {}),
      tabDescription: tab("tabDescription", "fa-solid fa-scroll", "EX2E.TabDescription")
    };

    return {
      ...context,
      item,
      tabs,
      system:      sys,
      config:      EX2E,
      damageTypes: [
        { value: "bashing",    label: game.i18n.localize("EX2E.DmgBashing") },
        { value: "lethal",     label: game.i18n.localize("EX2E.DmgLethal") },
        { value: "aggravated", label: game.i18n.localize("EX2E.DmgAggravated") }
      ],
      allTags:          EX2E.weaponTags,
      modeUi: (sys.modes ?? []).map(m => {
        const v = modeFieldVisibility(m);
        return { ...v, anyDefense: v.defense || v.shieldTag || v.shieldMobility };
      }),
      magicalMaterials: Object.entries(EX2E.magicalMaterials).map(([k, v]) => ({
        value: k,
        label: game.i18n.localize(v)
      })),
      isEditable: this.isEditable,
      enrichedDescription: await foundry.applications.ux.TextEditor.implementation.enrichHTML(itemDescription(this.document), {
        secrets: this.document.isOwner, relativeTo: this.document
      }),
      socketedSlots: buildSocketedSlots(this.document)
    };
  }

  static async #onAddMode(event, target) {
    const modes = foundry.utils.deepClone(this.document.system.modes ?? []);
    modes.push({ name: `Mode ${modes.length + 1}` });
    await this.document.update({ "system.modes": modes });
  }

  static async #onRemoveMode(event, target) {
    const idx = parseInt(target.dataset.index);
    const modes = foundry.utils.deepClone(this.document.system.modes ?? []);
    if (modes.length <= 1) return;                     // always keep at least one mode
    modes.splice(idx, 1);
    await this.document.update({ "system.modes": null });
    await this.document.update({ "system.modes": modes });
  }

  static async #onSocketHearthstone(_event, target) {
    const slotIndex = parseInt(target.dataset.slotIndex);
    const artifact  = this.document;
    const actor     = artifact.parent;
    if (!actor) return;

    const socketedIds = new Set();
    for (const item of actor.items) {
      const stones = item.system?.hearthstones;
      if (Array.isArray(stones)) {
        for (const id of stones) { if (id) socketedIds.add(id); }
      }
    }

    const available = actor.items.filter(i => i.type === "hearthstone" && !socketedIds.has(i.id));
    if (!available.length) {
      ui.notifications.warn(game.i18n.localize("EX2E.NoHearthstonesAvailable"));
      return;
    }

    const chosenId = await ex2ePrompt({
      window:      { title: game.i18n.localize("EX2E.SelectHearthstone") },
      content:     `<div class="ex2e-field"><select name="stoneId">
        ${available.map(s => `<option value="${s.id}">${s.name} (★${s.system.rating})</option>`).join("")}
      </select></div>`,
      ok:          { label: game.i18n.localize("EX2E.SocketHearthstone"), callback: (_ev, btn) => btn.form.elements.stoneId.value },
      rejectClose: false
    });
    if (!chosenId) return;

    const stones = foundry.utils.deepClone(artifact.system.hearthstones ?? []);
    stones[slotIndex] = chosenId;
    await artifact.update({ "system.hearthstones": stones });
  }

  static async #onUnsocketHearthstone(_event, target) {
    const slotIndex = parseInt(target.dataset.slotIndex);
    const stones    = foundry.utils.deepClone(this.document.system.hearthstones ?? []);
    stones[slotIndex] = "";
    await this.document.update({ "system.hearthstones": stones });
  }

  static async #onRemoveTag(event, target) {
    const modeIdx = parseInt(target.dataset.modeIndex);
    const tagIdx  = parseInt(target.dataset.index);
    const modes   = foundry.utils.deepClone(this.document.system.modes ?? []);
    if (!modes[modeIdx]) return;
    const tags = [...(modes[modeIdx].tags ?? [])];
    tags.splice(tagIdx, 1);
    modes[modeIdx].tags = tags;
    await this.document.update({ "system.modes": null });
    await this.document.update({ "system.modes": modes });
  }

  async _preparePartContext(partId, context, options) {
    context = await super._preparePartContext(partId, context, options);
    context.partId = partId;
    if (partId.startsWith("tab")) {
      context.cssClass = this.tabGroups.sheet === partId ? "active" : "";
    }
    return context;
  }

  _onRender(context, options) {
    this.element.querySelectorAll("select.tag-add").forEach(sel => {
      sel.addEventListener("change", async ev => {
        ev.stopPropagation();
        const tag = sel.value;
        const modeIdx = parseInt(sel.dataset.modeIndex);
        sel.value = "";
        const modes = foundry.utils.deepClone(this.document.system.modes ?? []);
        if (!modes[modeIdx]) return;
        const next = addUniqueTag(modes[modeIdx].tags, tag);
        if (!next) return;
        modes[modeIdx].tags = next;
        await this.document.update({ "system.modes": null });
        await this.document.update({ "system.modes": modes });
      });
    });

    this.element.querySelectorAll(".dot-rating .dot").forEach(dot => {
      dot.addEventListener("click", this.#onDotClick.bind(this));
    });
  }

  async #onDotClick(event) {
    if (!this.isEditable) return;
    const pip      = event.currentTarget;
    const track    = pip.closest(".dot-rating");
    const name     = track?.dataset.name;
    if (!name) return;

    const clicked  = parseInt(pip.dataset.value);
    const current  = parseInt(track.dataset.current ?? 0);
    const min      = parseInt(track.dataset.min ?? 0);
    // Only the first pip toggles to minimum; any other pip sets its own value.
    const newVal   = resolveNewDotValue(clicked, current, min);

    // ArrayField paths (system.modes.<i>.<field>) need clone-then-replace
    const modeMatch = name.match(/^system\.modes\.(\d+)\.(\w+)$/);
    if (modeMatch) {
      const idx   = parseInt(modeMatch[1]);
      const field = modeMatch[2];
      const modes = foundry.utils.deepClone(this.document.system.modes ?? []);
      if (!modes[idx]) return;
      modes[idx][field] = newVal;
      await this.document.update({ "system.modes": null });
      await this.document.update({ "system.modes": modes });
      return;
    }

    await this.document.update({ [name]: newVal });
  }
}
