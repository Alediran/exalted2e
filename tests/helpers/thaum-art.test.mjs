import { describe, it, expect } from "vitest";
import { artDegreeForProcedure, actorHasArt, fallbackArtSource } from "../../module/helpers/thaum-art.mjs";

describe("thaum-art helpers", () => {
  it("starts at degree 1 for low or missing minDegree", () => {
    expect(artDegreeForProcedure({ system: { minDegree: 1 } })).toBe(1);
    expect(artDegreeForProcedure({ system: {} })).toBe(1);
    expect(artDegreeForProcedure(null)).toBe(1);
  });
  it("uses the procedure minimum when higher, capped at 3", () => {
    expect(artDegreeForProcedure({ system: { minDegree: 2 } })).toBe(2);
    expect(artDegreeForProcedure({ system: { minDegree: 3 } })).toBe(3);
    expect(artDegreeForProcedure({ system: { minDegree: 9 } })).toBe(3);
  });
  it("detects an owned Art by artName", () => {
    const items = [{ type: "thaum-art", system: { artName: "Art of Alchemy" } }, { type: "charm", system: {} }];
    expect(actorHasArt(items, "Art of Alchemy")).toBe(true);
    expect(actorHasArt(items, "Art of Geomancy")).toBe(false);
  });
  it("builds a fallback Art source", () => {
    expect(fallbackArtSource("Art of Alchemy", 2)).toEqual({
      name: "Art of Alchemy", type: "thaum-art", system: { artName: "Art of Alchemy", degree: 2 }
    });
  });
});
