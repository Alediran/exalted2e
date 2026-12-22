import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

const charmTreeOpen = vi.fn();
const importOpen = vi.fn();
vi.mock("../../module/apps/charm-tree-dialog.mjs", () => ({ CharmTreeDialog: { open: (...a) => charmTreeOpen(...a) } }));
vi.mock("../../module/apps/import-dialog.mjs", () => ({ ImportDialog: { open: (...a) => importOpen(...a) } }));
let circleFolder = { id: "circle" };
vi.mock("../../module/setup/seeders.mjs", () => ({
  _getTheCircleFolder: () => circleFolder,
  _isInTheCircle: (id) => id === "circle" || id === "sub"
}));
const postNotice = vi.fn();
vi.mock("../../module/helpers/notice-cards.mjs", () => ({ postNotice: (...a) => postNotice(...a) }));
const rolls = [];
vi.mock("../../module/rolls/exalted-roll.mjs", () => ({
  ExaltedRoll: class {
    constructor(o) { this.o = o; rolls.push(o); }
    async evaluate() { return { toMessage: vi.fn().mockResolvedValue(undefined), present: vi.fn().mockResolvedValue(null), o: this.o }; }
  }
}));

const { registerUiButtonHooks } = await import("../../module/hooks/ui-buttons.mjs");

class FakeEl {
  constructor(tag = "div") {
    this.tag = tag; this.children = []; this.listeners = {}; this.dataset = {}; this.className = "";
    this.innerHTML = ""; this.textContent = ""; this.type = ""; this._q = {}; this.before = vi.fn((n) => { this.beforeNodes.push(n); });
    this.beforeNodes = [];
  }
  querySelector(s) { return this._q[s] ?? null; }
  appendChild(c) { this.children.push(c); return c; }
  addEventListener(t, fn) { this.listeners[t] = fn; }
}

let hooks, prev, doc;
function register() {
  hooks = {};
  Hooks.on = vi.fn((n, cb) => { (hooks[n] ??= []).push(cb); });
  registerUiButtonHooks();
}
const flush = () => new Promise(r => setTimeout(r, 0));

beforeEach(() => {
  prev = { on: Hooks.on, document: globalThis.document, CONST: globalThis.CONST, actors: game.actors, user: game.user, i18n: game.i18n, controls: globalThis.ui.controls, dlg: { ...foundry.applications.api.DialogV2 } };
  globalThis.document = { createElement: (t) => new FakeEl(t), createTextNode: (t) => ({ text: t }) };
  globalThis.CONST = { CHAT_MESSAGE_STYLES: { OTHER: 0 } };
  game.user = { isGM: true };
  game.i18n = { localize: k => k, format: (k, d) => `${k}:${JSON.stringify(d)}` };
  circleFolder = { id: "circle" };
  globalThis.ui.controls = { activate: vi.fn().mockResolvedValue(undefined) };
  foundry.applications.api.DialogV2.wait = vi.fn();
  foundry.applications.api.DialogV2.prompt = vi.fn();
  foundry.applications.api.DialogV2.confirm = vi.fn();
  charmTreeOpen.mockClear(); importOpen.mockClear(); postNotice.mockClear(); rolls.length = 0;
  register();
});
afterEach(() => {
  Hooks.on = prev.on; globalThis.document = prev.document; globalThis.CONST = prev.CONST;
  game.actors = prev.actors; game.user = prev.user; game.i18n = prev.i18n; globalThis.ui.controls = prev.controls;
  Object.assign(foundry.applications.api.DialogV2, prev.dlg);
});

describe("registration", () => {
  it("registers the expected hooks", () => {
    expect(Object.keys(hooks).sort()).toEqual(["getSceneControlButtons", "preCreateRegion", "renderActorDirectory", "renderCompendium", "renderItemDirectory"]);
    expect(hooks.renderItemDirectory).toHaveLength(2);
    expect(hooks.renderActorDirectory).toHaveLength(2);
  });
});

describe("renderCompendium / renderItemDirectory charm-tree buttons", () => {
  const footerHtml = (existing = null) => {
    const footer = new FakeEl();
    if (existing) footer._q[existing] = new FakeEl();
    const root = new FakeEl(); root._q[".directory-footer"] = footer;
    return { root, footer };
  };

  it("compendium: only for Item packs; adds one button that opens the tree; unwraps arrays", () => {
    const { root, footer } = footerHtml();
    hooks.renderCompendium[0]({ collection: { metadata: { type: "Actor" } } }, root);
    expect(footer.children).toHaveLength(0);
    hooks.renderCompendium[0]({ collection: { metadata: { type: "Item" } } }, [root]);
    expect(footer.children).toHaveLength(1);
    const btn = footer.children[0];
    expect(btn.className).toBe("charm-tree-compendium-btn");
    expect(btn.children[1].text).toBe(" EX2E.CharmTree.OpenTree");
    btn.listeners.click();
    expect(charmTreeOpen).toHaveBeenCalledTimes(1);
  });

  it("compendium: no footer or already-injected button is a no-op", () => {
    const app = { collection: { metadata: { type: "Item" } } };
    expect(() => hooks.renderCompendium[0](app, new FakeEl())).not.toThrow();
    expect(() => hooks.renderCompendium[0](app, null)).not.toThrow();
    const { root, footer } = footerHtml(".charm-tree-compendium-btn");
    hooks.renderCompendium[0](app, root);
    expect(footer.children).toHaveLength(0);
  });

  it("item directory: adds a charm-tree button once", () => {
    const { root, footer } = footerHtml();
    hooks.renderItemDirectory[0]({}, root);
    expect(footer.children[0].className).toBe("charm-tree-directory-btn");
    footer.children[0].listeners.click();
    expect(charmTreeOpen).toHaveBeenCalled();
    const dup = footerHtml(".charm-tree-directory-btn");
    hooks.renderItemDirectory[0]({}, dup.root);
    expect(dup.footer.children).toHaveLength(0);
    expect(() => hooks.renderItemDirectory[0]({}, new FakeEl())).not.toThrow();
  });
});

describe("GM import buttons", () => {
  const header = (sel = ".directory-header") => { const h = new FakeEl(); const root = new FakeEl(); root._q[sel] = h; return { h, root }; };

  it("item directory adds an import button for GMs (header fallback supported)", () => {
    const { h, root } = header();
    hooks.renderItemDirectory[1]({}, root);
    expect(h.children[0].className).toBe("ex2e-import-btn");
    expect(h.children[0].innerHTML).toContain("EX2E.ImportItems");
    h.children[0].listeners.click();
    expect(importOpen).toHaveBeenCalledWith("item");
    const alt = header("header");
    hooks.renderItemDirectory[1]({}, alt.root);
    expect(alt.h.children).toHaveLength(1);
  });

  it("actor directory import button opens the actor importer", () => {
    const { h, root } = header();
    hooks.renderActorDirectory[0]({}, root);
    expect(h.children[0].innerHTML).toContain("EX2E.ImportNPCs");
    h.children[0].listeners.click();
    expect(importOpen).toHaveBeenCalledWith("actor");
  });

  it("non-GMs and missing headers get nothing", () => {
    game.user = { isGM: false };
    const { h, root } = header();
    hooks.renderItemDirectory[1]({}, root);
    hooks.renderActorDirectory[0]({}, root);
    expect(h.children).toHaveLength(0);
    game.user = { isGM: true };
    expect(() => hooks.renderItemDirectory[1]({}, new FakeEl())).not.toThrow();
    expect(() => hooks.renderActorDirectory[0]({}, new FakeEl())).not.toThrow();
  });
});

describe("The Circle folder buttons", () => {
  function circleDom() {
    const folderHeader = new FakeEl();
    const folderEl = new FakeEl();
    folderEl._q[".folder-header .fa-folder"] = folderHeader;
    const root = new FakeEl();
    root._q['[data-folder-id="circle"]'] = folderEl;
    return { root, folderHeader };
  }
  const actor = (name, over = {}) => ({
    id: "id-" + name, name, type: "character", folder: { id: "circle" },
    system: { attributes: { dexterity: { value: 3 } }, abilities: { awareness: { value: 2 } }, experience: { value: 5, total: 20 }, willpower: { max: 6 }, motes: { peripheral: { max: 20 }, personal: { max: 10 } } },
    update: vi.fn().mockResolvedValue(undefined),
    getFlag: vi.fn().mockReturnValue(undefined), unsetFlag: vi.fn().mockResolvedValue(undefined), ...over
  });

  function inject() {
    const { root, folderHeader } = circleDom();
    hooks.renderActorDirectory[1]({}, root);
    const [roll, award, rest] = [folderHeader.beforeNodes[0], null, null];
    return { folderHeader, root };
  }

  it("injects three buttons in order and wires them", () => {
    const { folderHeader } = inject();
    const rest = folderHeader.beforeNodes[0];
    expect(rest.dataset.circleAction).toBe("rest");
    const award = rest.beforeNodes[0];
    expect(award.dataset.circleAction).toBe("awardXp");
    const roll = award.beforeNodes[0];
    expect(roll.dataset.circleAction).toBe("partyroll");
    for (const b of [rest, award, roll]) expect(typeof b.listeners.click).toBe("function");
  });

  it("does nothing for non-GMs, missing folder, missing elements or double injection", () => {
    game.user = { isGM: false };
    const a = circleDom(); hooks.renderActorDirectory[1]({}, a.root);
    expect(a.folderHeader.before).not.toHaveBeenCalled();
    game.user = { isGM: true };
    circleFolder = null;
    const b = circleDom(); hooks.renderActorDirectory[1]({}, b.root);
    expect(b.folderHeader.before).not.toHaveBeenCalled();
    circleFolder = { id: "circle" };
    expect(() => hooks.renderActorDirectory[1]({}, new FakeEl())).not.toThrow();
    const c = circleDom(); c.root._q['[data-folder-id="circle"]']._q[".folder-header .fa-folder"] = null;
    expect(() => hooks.renderActorDirectory[1]({}, c.root)).not.toThrow();
    const d = circleDom(); d.folderHeader._q[".circle-action-buttons"] = new FakeEl();
    hooks.renderActorDirectory[1]({}, d.root);
    expect(d.folderHeader.before).not.toHaveBeenCalled();
  });

  function clickers() {
    const { folderHeader } = inject();
    const rest = folderHeader.beforeNodes[0];
    const award = rest.beforeNodes[0];
    const roll = award.beforeNodes[0];
    return { roll: roll.listeners.click, award: award.listeners.click, rest: rest.listeners.click };
  }

  it("actions do nothing when The Circle has no folder or no characters", async () => {
    const { roll, award, rest } = clickers();
    game.actors = { filter: (fn) => [{ type: "npc", folder: { id: "circle" } }, { type: "character", folder: { id: "elsewhere" } }, { type: "character", folder: null }].filter(fn) };
    await roll(); await award(); await rest();
    expect(foundry.applications.api.DialogV2.prompt).not.toHaveBeenCalled();
    expect(foundry.applications.api.DialogV2.confirm).not.toHaveBeenCalled();
    circleFolder = null;
    await roll();
    expect(foundry.applications.api.DialogV2.prompt).not.toHaveBeenCalled();
  });

  it("party roll rolls Attribute+Ability for each character (min pool 1)", async () => {
    const { roll } = clickers();
    const a = actor("A"); const b = actor("B", { system: { attributes: {}, abilities: {} } });
    game.actors = { filter: (fn) => [a, b, actor("Out", { folder: { id: "other" } })].filter(fn) };
    foundry.applications.api.DialogV2.prompt.mockResolvedValueOnce({ attribute: "dexterity", ability: "awareness" });
    await roll();
    expect(rolls).toEqual([
      { pool: 5, actorName: "A", flavor: "dexterity + awareness" },
      { pool: 1, actorName: "B", flavor: "dexterity + awareness" }
    ]);
    foundry.applications.api.DialogV2.prompt.mockResolvedValueOnce(null);
    rolls.length = 0;
    await roll();
    expect(rolls).toEqual([]);
  });

  it("party-roll dialog callback reads form values with defaults", async () => {
    const { roll } = clickers();
    game.actors = { filter: (fn) => [actor("A")].filter(fn) };
    let cfg;
    foundry.applications.api.DialogV2.prompt.mockImplementationOnce(async (c) => { cfg = c; return null; });
    await roll();
    expect(cfg.content).toContain("EX2E.AttrDexterity");
    expect(cfg.content).toContain("EX2E.AbilityMartialarts");
    expect(cfg.ok.callback({}, { form: { elements: { attribute: { value: "wits" }, ability: { value: "war" } } } })).toEqual({ attribute: "wits", ability: "war" });
    expect(cfg.ok.callback({}, { form: { elements: {} } })).toEqual({ attribute: "dexterity", ability: "awareness" });
  });

  it("award XP updates value and total, then posts a notice naming the characters", async () => {
    const { award } = clickers();
    const a = actor("A"); const b = actor("B", { system: { experience: undefined } });
    game.actors = { filter: (fn) => [a, b].filter(fn) };
    foundry.applications.api.DialogV2.prompt.mockResolvedValueOnce({ awards: [{ id: a.id, xp: 3 }, { id: b.id, xp: 5 }], note: "session" });
    await award();
    expect(a.update).toHaveBeenCalledWith({ "system.experience.value": 8, "system.experience.total": 23 });
    expect(b.update).toHaveBeenCalledWith({ "system.experience.value": 5, "system.experience.total": 5 });
    expect(postNotice).toHaveBeenCalledWith("circleXpAwarded", { each: true, note: "session", names: "A +3, B +5" }, { style: 0 });

    foundry.applications.api.DialogV2.prompt.mockResolvedValueOnce(null);
    postNotice.mockClear(); a.update.mockClear();
    await award();
    expect(a.update).not.toHaveBeenCalled();
    expect(postNotice).not.toHaveBeenCalled();
  });

  it("award-XP pre-checks Stunt for a pending stunt and clears it for present players", async () => {
    const { award } = clickers();
    const a = actor("A", { getFlag: vi.fn().mockReturnValue(true) }); const b = actor("B");
    game.actors = { filter: (fn) => [a, b].filter(fn) };
    let cfg;
    foundry.applications.api.DialogV2.prompt.mockImplementationOnce(async (c) => { cfg = c; return { awards: [{ id: a.id, xp: 5 }], note: "", presentIds: [a.id] }; });
    await award();
    const rowA = cfg.content.split("data-award-row=").find(r => r.startsWith('"' + a.id));
    const rowB = cfg.content.split("data-award-row=").find(r => r.startsWith('"' + b.id));
    expect(rowA).toMatch(/name="stunt" checked/);
    expect(rowB).not.toMatch(/name="stunt" checked/);
    expect(a.unsetFlag).toHaveBeenCalledWith("exalted2e", "xpStuntPending");
    expect(b.unsetFlag).not.toHaveBeenCalled();
  });

  it("award-XP dialog builds one row per player and returns per-player awards", async () => {
    const { award } = clickers();
    const a = actor("A");
    game.actors = { filter: (fn) => [a].filter(fn) };
    let cfg;
    foundry.applications.api.DialogV2.prompt.mockImplementationOnce(async (c) => { cfg = c; return null; });
    await award();
    expect(cfg.content).toContain('data-award-row="' + a.id + '"');
    expect(cfg.content).toContain('name="basic"');
    expect(typeof cfg.render).toBe("function");
    const el = (flags) => ({ dataset: { awardRow: a.id }, querySelector: sel => ({ checked: !!flags[sel.match(/"(\w+)"/)[1]] }) });
    const vals = { '[name="basic"]': { value: "2" }, '[name="story"]': { checked: false }, '[name="extra"]': { value: "0" }, '[name="note"]': { value: " hi " } };
    const form = { querySelector: sel => vals[sel] ?? null, querySelectorAll: () => [el({ present: true, stunt: true })] };
    expect(cfg.ok.callback({}, { form })).toEqual({ awards: [{ id: a.id, xp: 3 }], note: "hi", presentIds: [a.id] });
  });

  it("rest restores pools after confirmation only", async () => {
    const { rest } = clickers();
    const a = actor("A"); const b = actor("B", { system: {} });
    game.actors = { filter: (fn) => [a, b].filter(fn) };
    foundry.applications.api.DialogV2.confirm.mockResolvedValueOnce(false);
    await rest();
    expect(a.update).not.toHaveBeenCalled();
    foundry.applications.api.DialogV2.confirm.mockResolvedValueOnce(true);
    await rest();
    expect(a.update).toHaveBeenCalledWith({
      "system.willpower.value": 6, "system.motes.peripheral.value": 20, "system.motes.personal.value": 10, "system.scenePeripheral": 0
    });
    expect(b.update).toHaveBeenCalledWith({
      "system.willpower.value": 0, "system.motes.peripheral.value": 0, "system.motes.personal.value": 0, "system.scenePeripheral": 0
    });
    expect(postNotice).toHaveBeenCalledWith("circleRestComplete", {}, { style: 0 });
    expect(foundry.applications.api.DialogV2.confirm.mock.calls[0][0].content).toContain('"n":2');
  });
});

describe("scene controls", () => {
  it("GM gets a terrain control with one hazard tool per shape plus a terrain tool", () => {
    const controls = {};
    hooks.getSceneControlButtons[0](controls);
    const tools = controls.terrain.tools;
    expect(Object.keys(tools)).toEqual([
      "placeHazard_circle", "placeHazard_ring", "placeHazard_emanation", "placeHazard_cone", "placeHazard_rect", "placeHazard_ray", "placeTerrain"
    ]);
    expect(tools.placeHazard_circle.order).toBe(100);
    expect(tools.placeTerrain.order).toBe(106);
    expect(tools.placeHazard_rect.title).toBe("EX2E.PlaceHazard: EX2E.AreaShapeRect");
  });
  it("non-GMs get nothing", () => {
    game.user = { isGM: false };
    const controls = {};
    hooks.getSceneControlButtons[0](controls);
    expect(controls.terrain).toBeUndefined();
  });
});

describe("hazard dialog and preCreateRegion", () => {
  const dialogEl = (vals) => ({ element: { querySelector: (sel) => {
    const name = sel.replace("[name=", "").replace("]", "");
    const v = vals[name];
    return typeof v === "boolean" ? { checked: v } : { value: v };
  } } });
  const region = () => ({ updateSource: vi.fn() });

  async function openHazard(tool = "circle") {
    const controls = {};
    hooks.getSceneControlButtons[0](controls);
    const key = `placeHazard_${tool === "rectangle" ? "rect" : tool}`;
    return controls.terrain.tools[key].onChange();
  }

  it("cancelled dialogs leave nothing pending", async () => {
    foundry.applications.api.DialogV2.wait.mockResolvedValueOnce(null);
    await openHazard();
    expect(ui.controls.activate).not.toHaveBeenCalled();
    const r = region();
    hooks.preCreateRegion[0](r, {}, {}, "u");
    expect(r.updateSource).not.toHaveBeenCalled();
  });

  it("confirmed hazard activates the region tool, then stamps behaviours on the next region once", async () => {
    foundry.applications.api.DialogV2.wait.mockResolvedValueOnce({ name: "Lava", damagePool: "7", traumaType: "aggravated", resistDifficulty: 2, terrainCost: 3, damageOnEntry: true, isSupernatural: false });
    await openHazard("circle");
    expect(ui.controls.activate).toHaveBeenCalledWith({ control: "regions", tool: "circle" });
    const r = region();
    hooks.preCreateRegion[0](r, {}, {}, "u");
    expect(r.updateSource).toHaveBeenCalledWith({
      name: "Lava", color: "#FF6600",
      behaviors: [
        { type: "hazardDamage", system: { damagePool: "7", traumaType: "aggravated", resistDifficulty: 2, damageOnEntry: true, isSupernatural: false } },
        { type: "modifyMovementCost", system: { cost: 3 } }
      ]
    });
    const again = region();
    hooks.preCreateRegion[0](again, {}, {}, "u");
    expect(again.updateSource).not.toHaveBeenCalled();
  });

  it("terrain cost 1 adds no movement-cost behaviour; shape tools map to Foundry tool names", async () => {
    foundry.applications.api.DialogV2.wait.mockResolvedValueOnce({ name: "N", damagePool: "5", traumaType: "lethal", resistDifficulty: 0, terrainCost: 1, damageOnEntry: false, isSupernatural: true });
    await openHazard("rectangle");
    expect(ui.controls.activate).toHaveBeenCalledWith({ control: "regions", tool: "rectangle" });
    const r = region();
    hooks.preCreateRegion[0](r);
    expect(r.updateSource.mock.calls[0][0].behaviors).toHaveLength(1);
  });

  it("hazard dialog confirm callback reads and defaults the form", async () => {
    let cfg;
    foundry.applications.api.DialogV2.wait.mockImplementationOnce(async (c) => { cfg = c; return null; });
    await openHazard();
    expect(cfg.content).toContain("Aggravated");
    const confirm = cfg.buttons[0].callback;
    expect(confirm({}, {}, dialogEl({ hazardName: " Pit ", damagePool: " 4 ", traumaType: "lethal", resistDifficulty: "2", terrainCost: "3", damageOnEntry: true, isSupernatural: false })))
      .toEqual({ name: "Pit", damagePool: "4", traumaType: "lethal", resistDifficulty: 2, terrainCost: 3, damageOnEntry: true, isSupernatural: false });
    expect(confirm({}, {}, dialogEl({ hazardName: "", damagePool: "", traumaType: "bashing", resistDifficulty: "x", terrainCost: "", damageOnEntry: false, isSupernatural: true })))
      .toEqual({ name: "Hazard", damagePool: "5", traumaType: "bashing", resistDifficulty: 0, terrainCost: 1, damageOnEntry: false, isSupernatural: true });
    expect(cfg.buttons[1]).toMatchObject({ action: "cancel", default: true });
  });

  it("terrain tool: confirm stamps a terrainModifier region; blank label falls back to the default name", async () => {
    const controls = {};
    hooks.getSceneControlButtons[0](controls);
    let cfg;
    foundry.applications.api.DialogV2.wait.mockImplementationOnce(async (c) => { cfg = c; return null; });
    await controls.terrain.tools.placeTerrain.onChange();
    const confirm = cfg.buttons[0].callback;
    expect(confirm({}, {}, dialogEl({ label: " Hill ", terrainType: "elevation", accuracyBonus: "2", dvBonus: "x", soakBonus: "1" })))
      .toEqual({ label: "Hill", terrainType: "elevation", accuracyBonus: 2, dvBonus: 0, soakBonus: 1 });

    foundry.applications.api.DialogV2.wait.mockResolvedValueOnce({ label: "", terrainType: "cover", accuracyBonus: 0, dvBonus: 1, soakBonus: 2 });
    await controls.terrain.tools.placeTerrain.onChange();
    expect(ui.controls.activate).toHaveBeenCalledWith({ control: "regions", tool: "rectangle" });
    const r = region();
    hooks.preCreateRegion[0](r);
    expect(r.updateSource).toHaveBeenCalledWith({
      name: "EX2E.TerrainModifier", color: "#0066FF",
      behaviors: [{ type: "terrainModifier", system: { terrainType: "cover", label: "", accuracyBonus: 0, dvBonus: 1, soakBonus: 2 } }]
    });

    foundry.applications.api.DialogV2.wait.mockResolvedValueOnce(null);
    ui.controls.activate.mockClear();
    await controls.terrain.tools.placeTerrain.onChange();
    expect(ui.controls.activate).not.toHaveBeenCalled();
  });

  it("a pending hazard takes precedence over pending terrain", async () => {
    foundry.applications.api.DialogV2.wait.mockResolvedValueOnce({ name: "H", damagePool: "1", traumaType: "lethal", resistDifficulty: 0, terrainCost: 1, damageOnEntry: false, isSupernatural: false });
    await openHazard();
    foundry.applications.api.DialogV2.wait.mockResolvedValueOnce({ label: "T", terrainType: "cover", accuracyBonus: 0, dvBonus: 0, soakBonus: 0 });
    const controls = {};
    hooks.getSceneControlButtons[0](controls);
    await controls.terrain.tools.placeTerrain.onChange();
    const r1 = region(); hooks.preCreateRegion[0](r1);
    expect(r1.updateSource.mock.calls[0][0].color).toBe("#FF6600");
    const r2 = region(); hooks.preCreateRegion[0](r2);
    expect(r2.updateSource.mock.calls[0][0].color).toBe("#0066FF");
  });
});
