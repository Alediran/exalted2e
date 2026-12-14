import { vi, describe, it, expect, afterEach } from "vitest";
import { Step2DefenseDialog } from "../../module/dialogs/step2-defense-dialog.mjs";
import { Ex2eDialog } from "../../module/apps/ex2e-dialog.mjs";
import { fakeEl, fakeRoot, mockFormData } from "../_helpers/fake-dom.mjs";

function setup(opts = {}, inputs = {}) {
  const resolve = vi.fn();
  const dialog = new Step2DefenseDialog(opts, resolve);
  const first = inputs.first === null ? null : fakeEl({ value: inputs.first ?? "0" });
  const second = inputs.second === null ? null : fakeEl({ value: inputs.second ?? "0" });
  const total = inputs.total === null ? null : fakeEl();
  const fm = fakeEl(), sm = fakeEl();
  dialog.element = fakeRoot({
    "[name='firstExcDice']": first, "[name='secondExcSucc']": second,
    ".exc-total-cost": total, ".exc-first-max": fm, ".exc-second-max": sm,
  });
  dialog.close = vi.fn();
  return { dialog, resolve, first, second, total, fm, sm };
}

let restore;
afterEach(() => { restore?.(); restore = null; });

describe("Step2DefenseDialog._onRender", () => {
  it("returns early with no excellency inputs", () => {
    const { dialog, total } = setup({}, { first: null, second: null });
    dialog._onRender({}, {});
    expect(total.textContent).toBe("");
  });

  it("updates caps and total on render", () => {
    const { dialog, first, second, total, fm, sm } = setup(
      { firstExcMax: 6, secondExcMax: 3 }, { first: "2", second: "1" });
    dialog._onRender({}, {});
    // firstAllowed = min(6, 6-2)=4 ; secondAllowed = min(3, floor((6-2)/2))=2
    expect(first.max).toBe(4);
    expect(second.max).toBe(2);
    expect(fm.textContent).toBe(4);
    expect(sm.textContent).toBe(2);
    expect(total.textContent).toBe(2 + 1 * 2);
  });

  it("clamps over-cap inputs down on input events", () => {
    const { dialog, first, second, total } = setup(
      { firstExcMax: 4, secondExcMax: 5 }, { first: "0", second: "0" });
    dialog._onRender({}, {});
    first.value = "9";
    first.fire("input");
    expect(first.value).toBe(4);
    second.value = "9";
    second.fire("input");
    // secondAllowed = floor((4-4)/2)=0 -> clamped to 0 ; firstAllowed = 4-0
    expect(second.value).toBe(0);
    // first is then pushed to 0 because second now claims 18 motes of budget
    expect(first.value).toBe(0);
    expect(total.textContent).toBe(0);
  });

  it("clamps negative allowances to zero", () => {
    const { dialog, first, second } = setup(
      { firstExcMax: 2, secondExcMax: 2 }, { first: "0", second: "3" });
    dialog._onRender({}, {});
    // firstAllowed = 2-6 = -4 -> max 0 ; second capped to floor(2/2)=1
    expect(first.max).toBe(0);
    expect(second.value).toBe(1);
  });

  it("works with only the first input and no total element", () => {
    const { dialog, first } = setup({ firstExcMax: 3 }, { second: null, total: null, first: "5" });
    dialog._onRender({}, {});
    expect(first.value).toBe(3);
  });

  it("works with only the second input", () => {
    const { dialog, second, total } = setup({ firstExcMax: 4, secondExcMax: 2 }, { first: null, second: "1" });
    dialog._onRender({}, {});
    expect(second.max).toBe(2);
    expect(total.textContent).toBe(2);
  });
});

describe("Step2DefenseDialog._collect and base actions", () => {
  it("_collect returns checked charms and parsed excellency", async () => {
    const { dialog } = setup();
    dialog.element = { querySelector: sel => (sel === "form" ? {} : null) };
    dialog._charms = [{ id: "a" }, { id: "b" }];
    restore = mockFormData({ "charm-a": true, "charm-b": false, firstExcDice: "3", secondExcSucc: "x", moteType: "personal" });
    expect(await dialog._collect()).toEqual({
      charmIds: ["a"],
      charmActivations: [{ id: "a", motesOverride: undefined }],
      firstExcDice: 3, secondExcSucc: 0, moteType: "personal",
    });
  });

  it("_collect defaults moteType to peripheral and tolerates missing _charms", async () => {
    const { dialog } = setup();
    dialog.element = { querySelector: () => ({}) };
    restore = mockFormData({});
    expect(await dialog._collect()).toEqual({
      charmIds: [], charmActivations: [], firstExcDice: 0, secondExcSucc: 0, moteType: "peripheral",
    });
  });

  it("base confirm resolves with the _collect value and closes", async () => {
    const { dialog, resolve } = setup();
    dialog.element = { querySelector: () => ({}) };
    restore = mockFormData({});
    await Ex2eDialog.DEFAULT_OPTIONS.actions.confirm.call(dialog);
    expect(resolve).toHaveBeenCalledWith(expect.objectContaining({ moteType: "peripheral" }));
    expect(dialog.close).toHaveBeenCalled();
  });

  it("base cancel resolves null and closes", () => {
    const { dialog, resolve } = setup();
    Ex2eDialog.DEFAULT_OPTIONS.actions.cancel.call(dialog);
    expect(resolve).toHaveBeenCalledWith(null);
    expect(dialog.close).toHaveBeenCalled();
  });
});
