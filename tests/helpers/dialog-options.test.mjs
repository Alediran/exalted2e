import { describe, it, expect } from "vitest";
import { normalizeChoices, buttonClass, shouldConfirmOnEnter } from "../../module/helpers/dialog-options.mjs";

describe("normalizeChoices", () => {
  it("accepts strings and objects, first is primary by default", () => {
    expect(normalizeChoices(["a", { id: "b", label: "Bee", icon: "fa-solid fa-x" }])).toEqual([
      { id: "a", label: "a", icon: null, variant: "primary" },
      { id: "b", label: "Bee", icon: "fa-solid fa-x", variant: "default" },
    ]);
  });
  it("keeps an explicit variant", () => {
    expect(normalizeChoices([{ id: "d", label: "Delete", variant: "danger" }])[0].variant).toBe("danger");
  });
  it("returns [] for non-arrays", () => { expect(normalizeChoices(null)).toEqual([]); });
});

describe("buttonClass", () => {
  it("maps variants to kit classes", () => {
    expect(buttonClass("primary")).toBe("ex2e-btn ex2e-btn--primary");
    expect(buttonClass("danger")).toBe("ex2e-btn ex2e-btn--danger");
    expect(buttonClass("ghost")).toBe("ex2e-btn ex2e-btn--ghost");
    expect(buttonClass("default")).toBe("ex2e-btn");
    expect(buttonClass("nonsense")).toBe("ex2e-btn");
  });
});

describe("shouldConfirmOnEnter", () => {
  it("is false for textarea, button, select and modified keys", () => {
    expect(shouldConfirmOnEnter({ key: "Enter", target: { tagName: "TEXTAREA" } })).toBe(false);
    expect(shouldConfirmOnEnter({ key: "Enter", target: { tagName: "BUTTON" } })).toBe(false);
    expect(shouldConfirmOnEnter({ key: "Enter", target: { tagName: "SELECT" } })).toBe(false);
    expect(shouldConfirmOnEnter({ key: "Enter", shiftKey: true, target: { tagName: "INPUT" } })).toBe(false);
  });
  it("is true for Enter in an input", () => {
    expect(shouldConfirmOnEnter({ key: "Enter", target: { tagName: "INPUT" } })).toBe(true);
    expect(shouldConfirmOnEnter({ key: "a", target: { tagName: "INPUT" } })).toBe(false);
  });
});
