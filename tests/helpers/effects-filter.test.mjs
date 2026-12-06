import { describe, it, expect } from "vitest";
import {
  EFFECT_CATEGORY_IDS, categoryOf, isEffectActive, summarizeEffect,
  matchesFilter, categoryCounts, effectKey, resolveActiveOnly, rowKind
} from "../../module/helpers/effects-filter.mjs";

describe("categoryOf", () => {
  it("returns the mapped category", () => {
    expect(categoryOf({ dvBonus: "defense" }, "dvBonus")).toBe("defense");
  });
  it("falls back to special for unmapped or missing maps", () => {
    expect(categoryOf({}, "nope")).toBe("special");
    expect(categoryOf(undefined, "nope")).toBe("special");
  });
});

describe("isEffectActive", () => {
  it("is false with no controls", () => {
    expect(isEffectActive([])).toBe(false);
  });
  it("follows a checkbox primary control", () => {
    expect(isEffectActive([{ type: "checkbox", checked: true }])).toBe(true);
    expect(isEffectActive([{ type: "checkbox", checked: false }])).toBe(false);
  });
  it("treats empty, zero, false and none values as off", () => {
    for (const value of ["", "0", "false", "none", "  "]) {
      expect(isEffectActive([{ type: "number", value }])).toBe(false);
    }
  });
  it("treats other values as on", () => {
    expect(isEffectActive([{ type: "select-one", value: "dodge" }])).toBe(true);
    expect(isEffectActive([{ type: "text", value: "2" }])).toBe(true);
  });
  it("is active when any control is on", () => {
    expect(isEffectActive([{ type: "checkbox", checked: false }, { type: "checkbox", checked: true }])).toBe(true);
    expect(isEffectActive([{ type: "select-one", value: "" }, { type: "text", value: "2d" }])).toBe(true);
  });
  it("treats the schema default as off", () => {
    expect(isEffectActive([{ type: "number", value: "1" }], "1")).toBe(false);
    expect(isEffectActive([{ type: "number", value: "2" }], "1")).toBe(true);
    expect(isEffectActive([{ type: "number", value: "1" }])).toBe(true);
  });
});

describe("summarizeEffect", () => {
  it("joins labelled non-empty values", () => {
    const out = summarizeEffect([
      { label: "Accuracy", type: "text", value: "+3" },
      { label: "Damage", type: "number", value: "0" },
      { label: "Rate", type: "number", value: "1" }
    ]);
    expect(out).toBe("Accuracy +3 · Rate 1");
  });
  it("shows the label of a checked checkbox and skips unchecked ones", () => {
    expect(summarizeEffect([
      { label: "Unblockable", type: "checkbox", checked: true },
      { label: "Piercing", type: "checkbox", checked: false }
    ])).toBe("Unblockable");
  });
  it("caps the list and adds an ellipsis", () => {
    const fields = ["a", "b", "c", "d"].map(l => ({ label: l, type: "text", value: "1" }));
    expect(summarizeEffect(fields)).toBe("a 1 · b 1 · c 1 …");
  });
  it("returns an empty string when nothing is set", () => {
    expect(summarizeEffect([{ label: "X", type: "text", value: "" }])).toBe("");
  });
});

describe("matchesFilter", () => {
  const fx = { name: "Attack Bonus", category: "attack", active: false };
  it("matches everything by default", () => {
    expect(matchesFilter(fx, {})).toBe(true);
  });
  it("filters by category", () => {
    expect(matchesFilter(fx, { category: "attack" })).toBe(true);
    expect(matchesFilter(fx, { category: "defense" })).toBe(false);
  });
  it("hides inactive effects when activeOnly is on", () => {
    expect(matchesFilter(fx, { activeOnly: true })).toBe(false);
    expect(matchesFilter({ ...fx, active: true }, { activeOnly: true })).toBe(true);
  });
  it("search ignores the category pill and matches names case-insensitively", () => {
    expect(matchesFilter(fx, { category: "defense", query: "attack" })).toBe(true);
    expect(matchesFilter(fx, { query: "soak" })).toBe(false);
  });
  it("search still honours activeOnly", () => {
    expect(matchesFilter(fx, { query: "attack", activeOnly: true })).toBe(false);
  });
});

describe("categoryCounts", () => {
  it("counts only active effects and includes every category", () => {
    const counts = categoryCounts([
      { category: "attack", active: true },
      { category: "attack", active: false },
      { category: "defense", active: true }
    ]);
    expect(counts.all).toBe(2);
    expect(counts.attack).toBe(1);
    expect(counts.defense).toBe(1);
    for (const id of EFFECT_CATEGORY_IDS) expect(counts).toHaveProperty(id);
  });
});

describe("effectKey and resolveActiveOnly", () => {
  it("builds scoped keys", () => {
    expect(effectKey("tier-1", "dvBonus")).toBe("tier-1:dvBonus");
  });
  it("is off by default and only on when the user turned it on and something is active", () => {
    expect(resolveActiveOnly(null, true)).toBe(false);
    expect(resolveActiveOnly(null, false)).toBe(false);
    expect(resolveActiveOnly(true, true)).toBe(true);
    expect(resolveActiveOnly(true, false)).toBe(false);
    expect(resolveActiveOnly(false, true)).toBe(false);
  });
});

describe("rowKind", () => {
  const cb = { type: "checkbox" }, num = { type: "number" };
  it("is simple for checkboxes and numbers only", () => {
    expect(rowKind({ hasBody: false, controls: [cb] })).toBe("simple");
    expect(rowKind({ hasBody: false, controls: [num] })).toBe("simple");
    expect(rowKind({ hasBody: false, controls: [cb, cb] })).toBe("simple");
  });
  it("is a box when it has a body or nothing to edit", () => {
    expect(rowKind({ hasBody: true, controls: [cb] })).toBe("box");
    expect(rowKind({ hasBody: false, controls: [] })).toBe("box");
    expect(rowKind({ hasBody: false })).toBe("box");
  });
  it("is a list when an add button exists, even with entries", () => {
    expect(rowKind({ hasBody: false, hasAdd: true, controls: [] })).toBe("list");
    expect(rowKind({ hasBody: false, hasAdd: true, controls: [{ type: "select-one" }] })).toBe("list");
  });
  it("is a field for one text or select control", () => {
    expect(rowKind({ hasBody: false, controls: [{ type: "select-one" }] })).toBe("field");
    expect(rowKind({ hasBody: false, controls: [{ type: "text" }] })).toBe("field");
  });
  it("is a box for several mixed controls", () => {
    expect(rowKind({ hasBody: false, controls: [{ type: "text" }, cb] })).toBe("box");
  });
});
