import { vi, describe, it, expect } from "vitest";

// The global foundry mock (tests/_setup/foundry-mocks.mjs) provides ApplicationV2 and
// HandlebarsApplicationMixin; add the DialogV2.wait stub the module destructures at load.
foundry.applications.api.DialogV2 = { wait: vi.fn(), confirm: vi.fn() };
foundry.utils.escapeHTML ??= s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const { Ex2eDialog, ex2eConfirm, ex2ePick } = await import("../../module/apps/ex2e-dialog.mjs");
const A = Ex2eDialog.DEFAULT_OPTIONS.actions;

function make(collect) {
  class Sub extends Ex2eDialog { _collect() { return collect(); } }
  const resolve = vi.fn();
  const d = new Sub({}, resolve);
  d.close = vi.fn();
  return { d, resolve };
}

describe("Ex2eDialog actions", () => {
  it("confirm resolves with an async _collect value and closes", async () => {
    const { d, resolve } = make(async () => ({ pool: 4 }));
    await A.confirm.call(d);
    expect(resolve).toHaveBeenCalledWith({ pool: 4 });
    expect(d.close).toHaveBeenCalledTimes(1);
  });

  it("confirm with undefined from _collect keeps the dialog open", async () => {
    const { d, resolve } = make(() => undefined);
    await A.confirm.call(d);
    expect(resolve).not.toHaveBeenCalled();
    expect(d.close).not.toHaveBeenCalled();
  });

  it("cancel resolves null and closes", () => {
    const { d, resolve } = make(() => 1);
    A.cancel.call(d);
    expect(resolve).toHaveBeenCalledWith(null);
    expect(d.close).toHaveBeenCalled();
  });

  it("_onClose resolves null when nothing resolved yet", () => {
    const { d, resolve } = make(() => 1);
    d._onClose({});
    expect(resolve).toHaveBeenCalledWith(null);
  });

  it("_onClose after a resolve does not resolve twice", async () => {
    const { d, resolve } = make(() => "x");
    await A.confirm.call(d);
    d._onClose({});
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(resolve).toHaveBeenCalledWith("x");
  });
});

describe("ex2eConfirm / ex2ePick", () => {
  it("ex2eConfirm calls DialogV2.confirm with kit classes and button configs", async () => {
    foundry.applications.api.DialogV2.confirm.mockResolvedValueOnce(true);
    const out = await ex2eConfirm({ title: "T", body: "B", danger: true });
    expect(out).toBe(true);
    const cfg = foundry.applications.api.DialogV2.confirm.mock.calls.at(-1)[0];
    expect(cfg.window).toEqual({ title: "T" });
    expect(cfg.classes).toEqual(["exalted2e", "roll-dialog"]);
    expect(cfg.content).toBe("B");
    expect(cfg.rejectClose).toBe(false);
    expect(cfg.yes.class).toBe("ex2e-btn ex2e-btn--danger");
    expect(cfg.yes.label).toBe("COMMON.Yes");
    expect(cfg.yes.default).toBe(true);
    expect(cfg.no.class).toBe("ex2e-btn");
    expect(cfg.no.label).toBe("COMMON.No");
  });

  it("ex2eConfirm uses the primary yes class when not dangerous", async () => {
    foundry.applications.api.DialogV2.confirm.mockResolvedValueOnce(false);
    expect(await ex2eConfirm({ title: "T" })).toBe(false);
    const cfg = foundry.applications.api.DialogV2.confirm.mock.calls.at(-1)[0];
    expect(cfg.yes.class).toBe("ex2e-btn ex2e-btn--primary");
    expect(cfg.content).toBe("");
  });

  it("ex2eConfirm returns null when the dialog is closed", async () => {
    foundry.applications.api.DialogV2.confirm.mockResolvedValueOnce(null);
    expect(await ex2eConfirm({ title: "T" })).toBeNull();
  });

  it("ex2eConfirm passes custom labels and icons through", async () => {
    foundry.applications.api.DialogV2.confirm.mockResolvedValueOnce(true);
    await ex2eConfirm({ title: "T", yes: "Y!", no: "N!", yesIcon: "fa-solid fa-gem", noIcon: "fa-solid fa-bolt" });
    const cfg = foundry.applications.api.DialogV2.confirm.mock.calls.at(-1)[0];
    expect(cfg.yes.label).toBe("Y!");
    expect(cfg.yes.icon).toBe("fa-solid fa-gem");
    expect(cfg.no.label).toBe("N!");
    expect(cfg.no.icon).toBe("fa-solid fa-bolt");
  });

  it("ex2eConfirm passes modal through only when set", async () => {
    foundry.applications.api.DialogV2.confirm.mockResolvedValue(true);
    await ex2eConfirm({ title: "T", modal: true });
    expect(foundry.applications.api.DialogV2.confirm.mock.calls.at(-1)[0].modal).toBe(true);
    await ex2eConfirm({ title: "T" });
    expect("modal" in foundry.applications.api.DialogV2.confirm.mock.calls.at(-1)[0]).toBe(false);
    foundry.applications.api.DialogV2.confirm.mockReset();
  });

  it("ex2eConfirm omits icon keys when none are given so DialogV2 defaults apply", async () => {
    foundry.applications.api.DialogV2.confirm.mockResolvedValueOnce(true);
    await ex2eConfirm({ title: "T" });
    const cfg = foundry.applications.api.DialogV2.confirm.mock.calls.at(-1)[0];
    expect("icon" in cfg.yes).toBe(false);
    expect("icon" in cfg.no).toBe(false);
  });

  it("ex2ePick single maps choices to buttons returning their id", async () => {
    foundry.applications.api.DialogV2.wait.mockResolvedValueOnce("b");
    await ex2ePick({ title: "T", choices: ["a", { id: "b", label: "Bee", icon: "fa-solid fa-x" }] });
    const cfg = foundry.applications.api.DialogV2.wait.mock.calls.at(-1)[0];
    expect(cfg.buttons.map(b => b.action)).toEqual(["a", "b"]);
    expect(cfg.buttons[1].icon).toBe("fa-solid fa-x");
    expect(cfg.buttons[1].callback()).toBe("b");
  });

  it("ex2ePick multi returns null when cancelled", async () => {
    foundry.applications.api.DialogV2.wait.mockResolvedValueOnce("cancel");
    expect(await ex2ePick({ title: "T", choices: ["a", "b"], multi: true })).toBeNull();
  });

  it("ex2ePick multi returns the checked ids", async () => {
    foundry.applications.api.DialogV2.wait.mockResolvedValueOnce(["a"]);
    expect(await ex2ePick({ title: "T", choices: ["a", "b"], multi: true })).toEqual(["a"]);
  });
});
