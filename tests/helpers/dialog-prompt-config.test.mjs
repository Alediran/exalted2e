import { describe, it, expect } from "vitest";
import { decoratePromptConfig, decorateWaitConfig } from "../../module/helpers/dialog-options.mjs";

describe("decoratePromptConfig", () => {
  it("adds base classes, kit OK class and rejectClose false", () => {
    const c = decoratePromptConfig({ window: { title: "T" }, ok: { label: "Go" } });
    expect(c.classes).toEqual(["exalted2e", "roll-dialog"]);
    expect(c.rejectClose).toBe(false);
    expect(c.ok.class).toBe("ex2e-btn ex2e-btn--primary");
    expect(c.ok.label).toBe("Go");
    expect(c.window.title).toBe("T");
  });
  it("keeps caller overrides and extra classes", () => {
    const c = decoratePromptConfig({ classes: ["x", "exalted2e"], rejectClose: true, ok: { class: "mine", callback: () => 1 } });
    expect(c.classes).toEqual(["exalted2e", "roll-dialog", "x"]);
    expect(c.rejectClose).toBe(true);
    expect(c.ok.class).toBe("mine");
    expect(typeof c.ok.callback).toBe("function");
  });
  it("works with no ok block", () => {
    expect(decoratePromptConfig({}).ok.class).toContain("ex2e-btn--primary");
  });
});

describe("decorateWaitConfig", () => {
  it("makes the default button primary and the rest plain", () => {
    const c = decorateWaitConfig({ buttons: [{ action: "a" }, { action: "b", default: true }, { action: "c" }] });
    expect(c.buttons.map(b => b.class)).toEqual(["ex2e-btn", "ex2e-btn ex2e-btn--primary", "ex2e-btn"]);
  });
  it("falls back to the first button when none is default", () => {
    const c = decorateWaitConfig({ buttons: [{ action: "a" }, { action: "b" }] });
    expect(c.buttons[0].class).toContain("--primary");
    expect(c.buttons[1].class).toBe("ex2e-btn");
  });
  it("keeps explicit button classes and sets rejectClose false", () => {
    const c = decorateWaitConfig({ buttons: [{ action: "a", class: "custom" }] });
    expect(c.buttons[0].class).toBe("custom");
    expect(c.rejectClose).toBe(false);
    expect(c.classes).toContain("roll-dialog");
  });
  it("handles missing buttons", () => {
    expect(decorateWaitConfig({}).buttons).toEqual([]);
  });
});
