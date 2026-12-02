import { vi, describe, it, expect, afterEach } from "vitest";
import { ActionBarConfig } from "../../module/apps/action-bar-config.mjs";
import { fakeEl } from "../_helpers/fake-dom.mjs";

const { moveUp, moveDown } = ActionBarConfig.DEFAULT_OPTIONS.actions;
const submit = ActionBarConfig.DEFAULT_OPTIONS.form.handler;

/** A sibling-linked list of fake pin rows inside a fake container. */
function makeList(keys, checkedKeys = []) {
  const rows = keys.map(k => {
    const cb = { checked: checkedKeys.includes(k) };
    const row = fakeEl({
      dataset: { actionKey: k },
      attrs: {},
      checkbox: cb,
      setAttribute(n, v) { this.attrs[n] = v; },
      getBoundingClientRect: () => ({ top: 100, height: 40 }),
      querySelector(sel) { return sel.includes("checkbox") ? cb : null; },
    });
    row.classList.add("ex2e-pin-row");
    row.closest = () => row;
    return row;
  });
  const container = { rows };
  const relink = () => rows.forEach((r, i) => {
    r.previousElementSibling = rows[i - 1] ?? null;
    r.nextElementSibling = rows[i + 1] ?? null;
  });
  rows.forEach(r => {
    r.before = other => { rows.splice(rows.indexOf(other), 1); rows.splice(rows.indexOf(r), 0, other); relink(); };
    r.after  = other => { rows.splice(rows.indexOf(other), 1); rows.splice(rows.indexOf(r) + 1, 0, other); relink(); };
  });
  relink();
  return container;
}
const order = c => c.rows.map(r => r.dataset.actionKey);
const ev = () => ({ preventDefault: vi.fn() });

describe("ActionBarConfig moveUp / moveDown", () => {
  it("moveUp moves a row before its predecessor", () => {
    const c = makeList(["a", "b", "c"]);
    const e = ev();
    moveUp(e, c.rows[1]);
    expect(e.preventDefault).toHaveBeenCalled();
    expect(order(c)).toEqual(["b", "a", "c"]);
  });
  it("moveUp on the first row is a no-op", () => {
    const c = makeList(["a", "b"]);
    moveUp(ev(), c.rows[0]);
    expect(order(c)).toEqual(["a", "b"]);
  });
  it("moveUp ignores a non-row previous sibling", () => {
    const c = makeList(["a", "b"]);
    c.rows[0].classList.remove("ex2e-pin-row");
    moveUp(ev(), c.rows[1]);
    expect(order(c)).toEqual(["a", "b"]);
  });
  it("moveUp tolerates a target with no row", () => {
    moveUp(ev(), { closest: () => null });
  });
  it("moveDown moves a row after its successor", () => {
    const c = makeList(["a", "b", "c"]);
    moveDown(ev(), c.rows[1]);
    expect(order(c)).toEqual(["a", "c", "b"]);
  });
  it("moveDown on the last row is a no-op", () => {
    const c = makeList(["a", "b"]);
    moveDown(ev(), c.rows[1]);
    expect(order(c)).toEqual(["a", "b"]);
  });
  it("moveDown tolerates a target with no row", () => {
    moveDown(ev(), { closest: () => null });
  });
});

describe("ActionBarConfig._onRender drag reorder", () => {
  function render(keys) {
    const c = makeList(keys);
    const body = { querySelectorAll: () => c.rows };
    const app = new ActionBarConfig();
    app.element = { querySelector: sel => sel === ".ex2e-action-bar-config-body" ? body : null };
    app._onRender({}, {});
    return c;
  }

  it("does nothing when the list is missing", () => {
    const app = new ActionBarConfig();
    app.element = { querySelector: () => null };
    expect(() => app._onRender({}, {})).not.toThrow();
  });

  it("marks rows draggable and toggles the dragging class", () => {
    const c = render(["a", "b"]);
    expect(c.rows[0].attrs.draggable).toBe("true");
    const dataTransfer = {};
    c.rows[0].fire("dragstart", { dataTransfer });
    expect(c.rows[0].classList.contains("ex2e-dragging")).toBe(true);
    expect(dataTransfer.effectAllowed).toBe("move");
    c.rows[0].fire("dragend");
    expect(c.rows[0].classList.contains("ex2e-dragging")).toBe(false);
  });

  it("dragstart tolerates a missing dataTransfer", () => {
    const c = render(["a"]);
    expect(() => c.rows[0].fire("dragstart", {})).not.toThrow();
  });

  it("dragover below the midpoint places the dragged row after the target", () => {
    const c = render(["a", "b", "c"]);
    c.rows[0].fire("dragstart", {});
    c.rows[1].fire("dragover", { preventDefault: vi.fn(), clientY: 130 });
    expect(order(c)).toEqual(["b", "a", "c"]);
  });

  it("dragover above the midpoint places the dragged row before the target", () => {
    const c = render(["a", "b", "c"]);
    const [a, , cc] = c.rows;
    cc.fire("dragstart", {});
    a.fire("dragover", { preventDefault: vi.fn(), clientY: 110 });
    expect(order(c)).toEqual(["c", "a", "b"]);
  });

  it("dragover without a dragged row or over itself does nothing", () => {
    const c = render(["a", "b"]);
    const pd = vi.fn();
    c.rows[1].fire("dragover", { preventDefault: pd, clientY: 130 });
    expect(pd).toHaveBeenCalled();
    expect(order(c)).toEqual(["a", "b"]);
    c.rows[0].fire("dragstart", {});
    c.rows[0].fire("dragover", { preventDefault: pd, clientY: 130 });
    expect(order(c)).toEqual(["a", "b"]);
  });
});

describe("ActionBarConfig form submit", () => {
  afterEach(() => vi.restoreAllMocks());

  it("saves the checked rows in DOM order and notifies", async () => {
    const c = makeList(["x", "y", "z"], ["z", "x"]);
    const set = vi.fn().mockResolvedValue(undefined);
    game.settings.set = set;
    const form = { querySelectorAll: () => c.rows };
    await submit({}, form, {});
    expect(set).toHaveBeenCalledWith("exalted2e", "actionBarPinned", ["x", "z"]);
    expect(ui.notifications.info).toHaveBeenCalledWith("EX2E.ActionBarSaved");
    delete game.settings.set;
  });

  it("drops rows with no action key", async () => {
    const c = makeList(["x", ""], ["x", ""]);
    const set = vi.fn().mockResolvedValue(undefined);
    game.settings.set = set;
    await submit({}, { querySelectorAll: () => c.rows }, {});
    expect(set.mock.calls[0][2]).toEqual(["x"]);
    delete game.settings.set;
  });
});
