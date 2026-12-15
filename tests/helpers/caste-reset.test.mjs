import { describe, it, expect } from "vitest";
import { casteAfterSplatSwitch } from "../../module/helpers/caste-reset.mjs";

const table = {
  solar: { dawn: "a", zenith: "b" },
  lunar: { full: "c", changing: "d" },
  mortal: {}
};

describe("casteAfterSplatSwitch", () => {
  it("keeps the caste when the new splat has it", () => {
    expect(casteAfterSplatSwitch("solar", "zenith", table)).toBe("zenith");
  });
  it("falls back to the first caste of the new splat", () => {
    expect(casteAfterSplatSwitch("lunar", "dawn", table)).toBe("full");
  });
  it("is empty for a splat without castes", () => {
    expect(casteAfterSplatSwitch("mortal", "dawn", table)).toBe("");
    expect(casteAfterSplatSwitch("unknown", "dawn", table)).toBe("");
  });
  it("handles a missing current caste or table", () => {
    expect(casteAfterSplatSwitch("solar", "", table)).toBe("dawn");
    expect(casteAfterSplatSwitch("solar", undefined, undefined)).toBe("");
  });
});
