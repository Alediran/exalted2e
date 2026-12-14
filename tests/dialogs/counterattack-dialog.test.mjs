import { vi, describe, it, expect, afterEach } from "vitest";
import { CounterattackDialog } from "../../module/dialogs/counterattack-dialog.mjs";
import { Ex2eDialog } from "../../module/apps/ex2e-dialog.mjs";
import { mockFormData } from "../_helpers/fake-dom.mjs";

function make(options = {}) {
  const resolve = vi.fn();
  const dialog = new CounterattackDialog(options, resolve);
  dialog.close = vi.fn();
  dialog.element = { querySelector: () => ({}) };
  return { dialog, resolve };
}

let restore;
afterEach(() => { restore?.(); restore = null; vi.restoreAllMocks(); });

describe("CounterattackDialog", () => {
  it("extends Ex2eDialog and no longer owns confirm/cancel/prompt", () => {
    expect(Object.getPrototypeOf(CounterattackDialog)).toBe(Ex2eDialog);
    expect(Object.hasOwn(CounterattackDialog, "prompt")).toBe(false);
    expect(Object.hasOwn(CounterattackDialog.DEFAULT_OPTIONS.actions ?? {}, "confirm")).toBe(false);
  });

  it("defaults constructor data", () => {
    const { dialog } = make();
    expect(dialog._data).toEqual({ charms: [], weaponModes: [], targetName: null });
  });

  it("_prepareContext maps charms with cost label", async () => {
    const charms = [{ id: "c1", name: "Counter", system: { cost: { formula: "3m" } } }];
    const { dialog } = make({ charms, targetName: "Foe", weaponModes: [{ weaponId: "w", modeIndex: 0 }] });
    const ctx = await dialog._prepareContext({});
    expect(ctx.targetName).toBe("Foe");
    expect(ctx.charms[0]).toMatchObject({ id: "c1", name: "Counter", costLabel: "3m" });
    expect(ctx.weaponModes).toHaveLength(1);
  });

  it("_collect returns charm, weapon and parsed mode index", async () => {
    const { dialog } = make();
    restore = mockFormData({ charmId: "c1", weaponMode: "w1::2" });
    expect(await dialog._collect()).toEqual({ charmId: "c1", weaponId: "w1", modeIndex: 2 });
  });

  it("_collect warns and returns undefined when the charm is missing", async () => {
    globalThis.ui = { notifications: { warn: vi.fn() } };
    const { dialog } = make();
    restore = mockFormData({ weaponMode: "w1::0" });
    expect(await dialog._collect()).toBeUndefined();
    expect(ui.notifications.warn).toHaveBeenCalled();
  });

  it("_collect warns and returns undefined when the weapon mode is missing", async () => {
    globalThis.ui = { notifications: { warn: vi.fn() } };
    const { dialog } = make();
    restore = mockFormData({ charmId: "c1" });
    expect(await dialog._collect()).toBeUndefined();
  });

  it("confirm with missing pick keeps the dialog open", async () => {
    globalThis.ui = { notifications: { warn: vi.fn() } };
    const { dialog, resolve } = make();
    restore = mockFormData({});
    await Ex2eDialog.DEFAULT_OPTIONS.actions.confirm.call(dialog);
    expect(resolve).not.toHaveBeenCalled();
    expect(dialog.close).not.toHaveBeenCalled();
  });

  it("cancel resolves null and closing afterwards does not resolve twice", () => {
    const { dialog, resolve } = make();
    Ex2eDialog.DEFAULT_OPTIONS.actions.cancel.call(dialog);
    dialog._onClose({});
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(resolve).toHaveBeenCalledWith(null);
  });

  it("closing unresolved resolves null", () => {
    const { dialog, resolve } = make();
    dialog._onClose({});
    expect(resolve).toHaveBeenCalledWith(null);
  });

  it("prompt returns a Promise", () => {
    expect(CounterattackDialog.prompt({})).toBeInstanceOf(Promise);
  });
});
