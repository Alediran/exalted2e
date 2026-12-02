import { vi, describe, it, expect, afterEach } from "vitest";
import { FlurryDeclarationDialog } from "../../module/dialogs/flurry-declaration-dialog.mjs";
import { fakeEl } from "../_helpers/fake-dom.mjs";

const A = FlurryDeclarationDialog.DEFAULT_OPTIONS.actions;

const weapon = (id, name, modes, { equipped = true, unarmed = false } = {}) => ({
  id, name, type: "weapon",
  system: { equipped, modes },
  getFlag: vi.fn((scope, key) => (key === "unarmed" ? unarmed : undefined)),
});

function makeActor(weapons = [], extra = {}) {
  const items = [...weapons];
  items.get = id => weapons.find(w => w.id === id);
  return { id: "act1", name: "Hero", items, system: {}, updateEmbeddedDocuments: vi.fn().mockResolvedValue(), ...extra };
}

function make(actor = makeActor(), options = {}) {
  const resolve = vi.fn();
  const d = new FlurryDeclarationDialog({ actor, ...options }, resolve);
  d.render = vi.fn(); d.close = vi.fn();
  return { d, resolve };
}

// ── fake flurry form ────────────────────────────────────────────────────
function makeOption(value, disabled = false) { return { value, disabled }; }

/**
 * rows: [{ key, speed, dv, weaponId, options: [values], disabledOptions: Set }]
 */
function makeForm(rows) {
  const formRows = [], drawRows = [], selects = [], drawSelects = [], inputs = [];
  rows.forEach((r, i) => {
    const speed = fakeEl({ value: String(r.speed ?? 0) });
    const dv = fakeEl({ value: String(r.dv ?? 0) });
    const optionList = (r.options ?? [r.key]).map(v => makeOption(v, r.disabledOptions?.has(v)));
    const select = fakeEl({
      value: r.key, options: optionList,
      get selectedIndex() { return optionList.findIndex(o => o.value === this.value); },
      querySelectorAll: sel => (sel === "option" ? optionList : []),
    });
    const row = fakeEl({ dataset: { index: String(i) }, querySelector: sel => ({
      "[name$='.actionKey']": select, "[name$='.speed']": speed, "[name$='.dvMod']": dv,
    })[sel] ?? null });
    select.closest = () => row;
    select.currentTarget = select;
    const wSelect = fakeEl({ value: r.weaponId ?? "" });
    const drawRow = fakeEl({ dataset: { index: String(i) }, querySelector: sel => (sel === "[name$='.weaponId']" ? wSelect : null) });
    formRows.push(row); selects.push(select); drawRows.push(drawRow); drawSelects.push(wSelect); inputs.push(speed, dv);
    row._speed = speed; row._dv = dv; row._select = select;
  });
  const previewNodes = [fakeEl({ dataset: { preview: "speed" } }), fakeEl({ dataset: { preview: "bogus" } })];
  const panel = { querySelectorAll: () => previewNodes };
  const form = {
    drawRows, formRows, previewNodes,
    querySelectorAll(sel) {
      if (sel === ".flurry-row[data-index] [name$='.actionKey']") return selects;
      if (sel === ".flurry-draw-row [name$='.weaponId']") return drawSelects;
      if (sel.startsWith(".flurry-row[data-index] [name$='.speed']")) return inputs;
      if (sel === ".flurry-row[data-index]") return formRows;
      return [];
    },
    querySelector(sel) {
      if (sel === ".flurry-preview") return form.noPanel ? null : panel;
      const m = /^\.flurry-draw-row\[data-index='(\d+)'\]$/.exec(sel);
      return m ? drawRows[Number(m[1])] ?? null : null;
    },
  };
  return form;
}

function attach(d, form) {
  d.element = { querySelector: sel => (sel === "form" ? form : null) };
}

afterEach(() => { game.combat = null; });

describe("FlurryDeclarationDialog construction and rows", () => {
  it("starts with two rows seeded from the first flurry action", () => {
    const { d } = make();
    expect(d._actions).toHaveLength(2);
    expect(d._actions[0]).toEqual({ actionKey: "move", speed: 0, dvMod: 0, weaponId: "" });
    expect(d._actorName).toBe("Hero");
  });
  it("accepts an explicit actor name and no actor", () => {
    const { d } = make(null, { actorName: "Ghost" });
    expect(d._actorName).toBe("Ghost");
    expect(d._actor).toBeNull();
  });
  it("_rowFromAction reads config and falls back for unknown keys", () => {
    const { d } = make();
    expect(d._rowFromAction("dash")).toEqual({ actionKey: "dash", speed: 3, dvMod: 2, weaponId: "" });
    expect(d._rowFromAction("nope")).toMatchObject({ actionKey: "nope", speed: 0, dvMod: 0 });
  });
});

describe("FlurryDeclarationDialog option building", () => {
  const sword = weapon("w1", "Sword", [{ name: "Slash", effectiveSpeed: 4 }, { name: "Stab", speed: 6 }], { equipped: false });
  const bow = weapon("w2", "Bow", [{ name: "Shoot" }], { equipped: true });

  it("lists flurry actions plus one option per weapon mode with disabled state", () => {
    const { d } = make(makeActor([sword, bow, { id: "x", type: "armor", system: {} }]));
    const opts = d._buildActionOptions();
    const keys = opts.map(o => o.key);
    expect(keys).toContain("move");
    expect(keys).not.toContain("guard");
    expect(keys).not.toContain("clinchHold");
    const slash = opts.find(o => o.key === "weapon:w1:0");
    expect(slash).toMatchObject({ label: "Sword — Slash", speed: 4, dvMod: 1, disabled: true });
    expect(opts.find(o => o.key === "weapon:w1:1").speed).toBe(6);
    expect(opts.find(o => o.key === "weapon:w2:0")).toMatchObject({ label: "Bow", speed: 5, disabled: false });
    expect(d._buildActionOptions(new Set(["w1"])).find(o => o.key === "weapon:w1:0").disabled).toBe(false);
  });

  it("includes clinch actions only for the clinch controller", () => {
    const { d } = make();
    game.combat = { combatants: [{ actorId: "act1", flags: { exalted2e: { clinch: { role: "controller" } } } }] };
    expect(d._buildActionOptions().map(o => o.key)).toContain("clinchHold");
    game.combat = { combatants: [{ actorId: "act1", flags: { exalted2e: { clinch: { role: "target" } } } }] };
    expect(d._buildActionOptions().map(o => o.key)).not.toContain("clinchHold");
  });

  it("tolerates a missing actor", () => {
    const { d } = make(null);
    expect(d._buildActionOptions().length).toBeGreaterThan(0);
    expect(d._buildUnequippedWeapons()).toEqual([]);
  });

  it("collects drawn weapon ids from draw rows with a weapon", () => {
    const { d } = make();
    d._actions = [{ actionKey: "draw", weaponId: "w1" }, { actionKey: "draw", weaponId: "" }, { actionKey: "move" }];
    expect([...d._collectDrawnIds()]).toEqual(["w1"]);
  });

  it("normalizes rows pointing at unavailable weapon modes back to the default action", () => {
    const { d } = make(makeActor([sword]));
    d._actions = [{ actionKey: "weapon:w1:0", speed: 4, dvMod: 1, weaponId: "" }, { actionKey: "move", speed: 0, dvMod: 0, weaponId: "" }];
    d._normalizeActions(new Set());
    expect(d._actions[0].actionKey).toBe("move");
    d._actions[0] = { actionKey: "weapon:w1:0", speed: 4, dvMod: 1, weaponId: "" };
    d._normalizeActions(new Set(["w1"]));
    expect(d._actions[0].actionKey).toBe("weapon:w1:0");
  });

  it("lists only unequipped, non-unarmed weapons for the draw picker", () => {
    const fist = weapon("w3", "Fist", [{}], { equipped: false, unarmed: true });
    const { d } = make(makeActor([sword, bow, fist, { id: "a", type: "armor", system: {} }]));
    expect(d._buildUnequippedWeapons()).toEqual([{ id: "w1", name: "Sword" }]);
  });
});

describe("FlurryDeclarationDialog._prepareContext", () => {
  it("assembles the dialog context with preview and canRemove", async () => {
    const { d } = make(makeActor([weapon("w1", "Sword", [{ name: "A" }], { equipped: false })]));
    const ctx = await d._prepareContext({});
    expect(ctx.actorName).toBe("Hero");
    expect(ctx.canRemove).toBe(false);
    expect(ctx.drawActionKey).toBe("draw");
    expect(ctx.isClinchController).toBeFalsy();
    expect(ctx.unequippedWeapons).toEqual([{ id: "w1", name: "Sword" }]);
    expect(ctx.preview).toMatchObject({ count: 2 });
    d._actions.push({ actionKey: "move", speed: 0, dvMod: 0, weaponId: "" });
    expect((await d._prepareContext({})).canRemove).toBe(true);
  });
});

describe("FlurryDeclarationDialog form sync and preview", () => {
  it("_syncFromForm reads rows, draw pickers and applies defaults", () => {
    const { d } = make();
    const form = makeForm([{ key: "draw", speed: 5, dv: 1, weaponId: "w1" }, { key: "move", speed: "x", dv: "" }]);
    attach(d, form);
    d._syncFromForm();
    expect(d._actions).toEqual([
      { actionKey: "draw", speed: 5, dvMod: 1, weaponId: "w1" },
      { actionKey: "move", speed: 0, dvMod: 0, weaponId: "" },
    ]);
  });
  it("_syncFromForm keeps actions when the form is missing or has no rows", () => {
    const { d } = make();
    const before = d._actions;
    d.element = { querySelector: () => null };
    d._syncFromForm();
    attach(d, makeForm([]));
    d._syncFromForm();
    expect(d._actions).toBe(before);
  });
  it("_updatePreview writes known preview values into the panel", () => {
    const { d } = make();
    const form = makeForm([{ key: "dash", speed: 3, dv: 2 }, { key: "move", speed: 0, dv: 0 }]);
    attach(d, form);
    d._updatePreview();
    expect(form.previewNodes[0].textContent).toBe("3");
    expect(form.previewNodes[1].textContent).toBe("");
    form.noPanel = true;
    expect(() => d._updatePreview()).not.toThrow();
  });
  it("_updatePreview tolerates a missing element", () => {
    const { d } = make();
    d.element = { querySelector: () => null };
    expect(() => d._updatePreview()).not.toThrow();
  });
});

describe("FlurryDeclarationDialog._updateRowValidity", () => {
  const sword = weapon("w1", "Sword", [{ name: "Slash", effectiveRate: 2 }], { equipped: true });
  const holstered = weapon("w2", "Axe", [{ name: "Chop", rate: 1 }], { equipped: false });
  const opts = ["move", "draw", "weapon:w1:0", "weapon:w2:0", "weapon:ghost:0", ""];

  it("disables weapon options by equipped state, drawn weapons and mode rate", () => {
    const { d } = make(makeActor([sword, holstered]));
    const form = makeForm([
      { key: "weapon:w1:0", speed: 4, dv: 1, options: opts },
      { key: "weapon:w1:0", speed: 4, dv: 1, options: opts },
      { key: "draw", speed: 5, dv: 1, weaponId: "w2", options: opts },
    ]);
    attach(d, form);
    d._updateRowValidity();
    const byVal = (row, v) => form.formRows[row]._select.options.find(o => o.value === v);
    expect(byVal(0, "weapon:w1:0").disabled).toBe(false);   // rate 2, others use 1
    expect(byVal(0, "weapon:w2:0").disabled).toBe(false);   // drawn by the third row
    expect(byVal(0, "move").disabled).toBe(false);
    expect(byVal(0, "weapon:ghost:0").disabled).toBe(false); // unknown weapon skipped
  });

  it("disables a mode that is spent and resets the row that currently holds it", () => {
    const { d } = make(makeActor([holstered]));
    const form = makeForm([
      { key: "weapon:w2:0", speed: 4, dv: 1, options: opts },
      { key: "move", speed: 0, dv: 0, options: opts },
    ]);
    form.drawRows[1].classList.add("x");
    attach(d, form);
    d._updateRowValidity();   // holstered and not drawn: row 0's selection becomes invalid
    expect(form.formRows[0]._select.value).toBe("move");
    expect(form.formRows[0]._speed.value).toBe(0);
    expect(form.formRows[0]._dv.value).toBe(0);
    expect(form.drawRows[0].classList.contains("hidden")).toBe(true);
  });

  it("honours the charm rate bonus", () => {
    const { d } = make(makeActor([holstered], { system: { bonuses: { rateBonus: 1 } } }));
    expect(d._computeCharmRateBonus()).toBe(1);
    const form = makeForm([
      { key: "draw", speed: 5, dv: 1, weaponId: "w2", options: opts },
      { key: "weapon:w2:0", speed: 4, dv: 1, options: opts },
      { key: "weapon:w2:0", speed: 4, dv: 1, options: opts },
    ]);
    attach(d, form);
    d._updateRowValidity();
    // rate 1 + bonus 1 = 2 uses allowed, two rows use it: both stay selectable.
    expect(form.formRows[1]._select.value).toBe("weapon:w2:0");
    expect(form.formRows[2]._select.value).toBe("weapon:w2:0");
    expect(form.formRows[1]._select.options.find(o => o.value === "weapon:w2:0").disabled).toBe(false);
  });

  it("does nothing without a form", () => {
    const { d } = make();
    d.element = { querySelector: () => null };
    expect(() => d._updateRowValidity()).not.toThrow();
    expect(d._computeCharmRateBonus()).toBe(0);
  });
});

describe("FlurryDeclarationDialog._onRender", () => {
  it("does nothing without a form", () => {
    const { d } = make();
    d.element = { querySelector: () => null };
    expect(() => d._onRender({}, {})).not.toThrow();
  });

  it("changing an action copies speed/dv, toggles the draw row and refreshes", () => {
    const { d } = make();
    d._actionOptions = [{ key: "dash", speed: 3, dvMod: 2 }];
    const form = makeForm([{ key: "dash", speed: 0, dv: 0, options: ["dash", "draw"] }, { key: "move" }]);
    attach(d, form);
    d._onRender({}, {});
    const select = form.formRows[0]._select;
    select.fire("change");
    expect(form.formRows[0]._speed.value).toBe(3);
    expect(form.formRows[0]._dv.value).toBe(2);
    expect(form.drawRows[0].classList.contains("hidden")).toBe(true);
    select.value = "draw";
    d._actionOptions = [];
    select.fire("change");
    expect(form.drawRows[0].classList.contains("hidden")).toBe(false);
  });

  it("weapon pickers and speed/dv inputs refresh the preview", () => {
    const { d } = make();
    const spy = vi.spyOn(d, "_updatePreview");
    const form = makeForm([{ key: "move" }, { key: "move" }]);
    attach(d, form);
    d._onRender({}, {});
    spy.mockClear();
    form.drawRows[0].querySelector("[name$='.weaponId']").fire("change");
    expect(spy).toHaveBeenCalledTimes(1);
    form.formRows[0]._speed.fire("input");
    form.formRows[1]._dv.fire("input");
    expect(spy).toHaveBeenCalledTimes(3);
  });
});

describe("FlurryDeclarationDialog actions", () => {
  it("addAction syncs, appends a default row and re-renders", () => {
    const { d } = make();
    attach(d, makeForm([{ key: "dash", speed: 3, dv: 2 }, { key: "move" }]));
    A.addAction.call(d, {}, {});
    expect(d._actions).toHaveLength(3);
    expect(d._actions[0].actionKey).toBe("dash");
    expect(d.render).toHaveBeenCalled();
  });

  it("removeAction removes by index but never below two rows", () => {
    const { d } = make();
    attach(d, makeForm([{ key: "dash" }, { key: "move" }, { key: "jump" }]));
    A.removeAction.call(d, {}, { dataset: { index: "1" } });
    expect(d._actions.map(a => a.actionKey)).toEqual(["dash", "jump"]);
    A.removeAction.call(d, {}, { dataset: { index: "0" } });
    expect(d._actions).toHaveLength(2);
  });

  it("removeAction ignores an invalid index", () => {
    const { d } = make();
    attach(d, makeForm([{ key: "dash" }, { key: "move" }, { key: "jump" }]));
    A.removeAction.call(d, {}, { dataset: {} });
    expect(d._actions).toHaveLength(3);
    expect(d.render).toHaveBeenCalled();
  });

  it("cancel resolves null and closes; close without a result resolves null", () => {
    const a = make();
    A.cancel.call(a.d, {}, {});
    expect(a.resolve).toHaveBeenCalledWith(null);
    expect(a.d.close).toHaveBeenCalled();
    const b = make();
    b.d._onClose({});
    expect(b.resolve).toHaveBeenCalledWith(null);
    const c = make();
    c.d._resolved = true;
    c.d._onClose({});
    expect(c.resolve).not.toHaveBeenCalled();
  });

  it("labels config actions, weapon modes, and unknown keys", () => {
    const { d } = make();
    expect(d._labelForActionKey("dash")).toBe("EX2E.ActionDash");
    d._actionOptions = [{ key: "weapon:w1:0", label: "Sword" }];
    expect(d._labelForActionKey("weapon:w1:0")).toBe("Sword");
    expect(d._labelForActionKey("weapon:zz:0")).toBe("weapon:zz:0");
  });

  it("prompt renders a dialog that resolves via close", async () => {
    const spy = vi.spyOn(FlurryDeclarationDialog.prototype, "render").mockImplementation(function () { this._onClose({}); });
    await expect(FlurryDeclarationDialog.prompt({ actor: makeActor() })).resolves.toBeNull();
    spy.mockRestore();
  });
});

describe("FlurryDeclarationDialog confirm", () => {
  const sword = weapon("w1", "Sword", [{ name: "Slash" }], { equipped: false });

  it("equips drawn weapons and resolves enriched actions with the preview totals", async () => {
    const actor = makeActor([sword]);
    const { d, resolve } = make(actor);
    d._actionOptions = [{ key: "weapon:w1:0", label: "Sword" }];
    attach(d, makeForm([
      { key: "draw", speed: 5, dv: 1, weaponId: "w1" },
      { key: "weapon:w1:0", speed: 5, dv: 1 },
    ]));
    await A.confirm.call(d, {}, {});
    expect(actor.updateEmbeddedDocuments).toHaveBeenCalledWith("Item", [{ _id: "w1", "system.equipped": true }]);
    const arg = resolve.mock.calls[0][0];
    expect(arg.actorId).toBe("act1");
    expect(arg.actorName).toBe("Hero");
    expect(arg.count).toBe(2);
    expect(arg.actions[0]).toMatchObject({ actionKey: "draw", isDraw: true, drawnWeaponName: "Sword", name: "EX2E.ActionDraw" });
    expect(arg.actions[1]).toMatchObject({ isAttack: true, weaponId: "w1", modeIndex: 0, name: "Sword" });
    expect(d.close).toHaveBeenCalled();
  });

  it("does not re-equip equipped or unknown weapons", async () => {
    const actor = makeActor([weapon("w9", "Spear", [{}], { equipped: true })]);
    const { d } = make(actor);
    attach(d, makeForm([{ key: "draw", weaponId: "w9" }, { key: "draw", weaponId: "gone" }]));
    await A.confirm.call(d, {}, {});
    expect(actor.updateEmbeddedDocuments).not.toHaveBeenCalled();
  });

  it("a draw row without a picked weapon gets an empty weapon name; plain rows pass through", async () => {
    const { d, resolve } = make(makeActor());
    attach(d, makeForm([{ key: "draw", speed: 5, dv: 1 }, { key: "move", speed: 0, dv: 0 }]));
    await A.confirm.call(d, {}, {});
    const arg = resolve.mock.calls[0][0];
    expect(arg.actions[0].drawnWeaponName).toBe("");
    expect(arg.actions[1]).not.toHaveProperty("isAttack");
  });

  it("works without an actor", async () => {
    const { d, resolve } = make(null, { actorName: "Ghost" });
    attach(d, makeForm([{ key: "move" }, { key: "move" }]));
    await A.confirm.call(d, {}, {});
    expect(resolve.mock.calls[0][0]).toMatchObject({ actorId: null, actorName: "Ghost" });
  });

  it("warns when fewer than two actions remain", async () => {
    const { d, resolve } = make();
    d._actions = [{ actionKey: "move", speed: 0, dvMod: 0, weaponId: "" }];
    d.element = { querySelector: () => null };
    await A.confirm.call(d, {}, {});
    expect(ui.notifications.warn).toHaveBeenCalledWith("EX2E.FlurryMinTwoActions");
    expect(resolve).not.toHaveBeenCalled();
  });
});
