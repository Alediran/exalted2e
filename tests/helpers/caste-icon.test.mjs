import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { CASTE_ICON_TYPES, casteIconAlpha, casteIconPath, supportsCasteIcon } from "../../module/helpers/caste-icon.mjs";

const toDisk = p => p.replace("systems/exalted2e/", "");

describe("supportsCasteIcon", () => {
  it("allows Solar, Lunar, Abyssal, Sidereal and Infernal only", () => {
    expect(CASTE_ICON_TYPES).toEqual(["solar", "lunar", "abyssal", "sidereal", "infernal"]);
    for (const t of ["terrestrial", "alchemical", "fairfolk", "mortal", "spirit", ""]) expect(supportsCasteIcon(t)).toBe(false);
  });
});

describe("casteIconPath", () => {
  const cases = {
    solar:     ["dawn", "zenith", "twilight", "night", "eclipse"],
    lunar:     ["full", "changing", "no", "casteless"],
    abyssal:   ["dawn", "zenith", "twilight", "night", "eclipse"],
    sidereal:  ["journeys", "serenity", "battles", "secrets", "endings"],
    infernal:  ["slayer", "scourge", "defiler", "malefactor", "fiend"],
  };
  for (const [type, castes] of Object.entries(cases)) {
    it.each(castes)(`${type} %s points at an icon that exists`, caste => {
      const path = casteIconPath(type, caste);
      expect(path).toBeTruthy();
      expect(fs.existsSync(toDisk(path)), path).toBe(true);
    });
  }
  it("maps Abyssal and Lunar caste keys to their file names", () => {
    expect(casteIconPath("abyssal", "dawn")).toMatch(/abyssal\/Dusk\.webp$/);
    expect(casteIconPath("lunar", "full")).toMatch(/lunar\/FullMoon\.webp$/);
  });
  it("returns null for unsupported types and empty castes", () => {
    expect(casteIconPath("terrestrial", "air")).toBeNull();
    expect(casteIconPath("alchemical", "jade")).toBeNull();
    expect(casteIconPath("solar", "")).toBeNull();
  });
});

describe("casteIconAlpha", () => {
  it("hides at 0, is half transparent at 1-3 and opaque at 4+", () => {
    expect(casteIconAlpha(0)).toBe(0);
    for (const n of [1, 2, 3]) expect(casteIconAlpha(n)).toBe(0.5);
    for (const n of [4, 8, 20]) expect(casteIconAlpha(n)).toBe(1);
  });
  it("tolerates missing values", () => {
    expect(casteIconAlpha(undefined)).toBe(0);
  });
});

import { CASTE_ICON_DEFAULTS, casteIconLayout } from "../../module/helpers/caste-icon.mjs";

describe("casteIconLayout", () => {
  it("defaults match the original look: centered on the top edge, 31.5% of the width", () => {
    expect(CASTE_ICON_DEFAULTS).toEqual({ scale: 100, offsetX: 0, offsetY: 0 });
    expect(casteIconLayout(100, 100)).toEqual({ size: 32, x: 50, y: 0 });
  });
  it("keeps the base size between 22 and 58 px", () => {
    expect(casteIconLayout(40, 40).size).toBe(22);
    expect(casteIconLayout(400, 400).size).toBe(58);
  });
  it("scales the icon by percent", () => {
    expect(casteIconLayout(100, 100, { scale: 200 }).size).toBe(63);
    expect(casteIconLayout(100, 100, { scale: 50 }).size).toBe(16);
  });
  it("offsets by percent of token width and height", () => {
    expect(casteIconLayout(100, 200, { offsetX: 10, offsetY: -25 })).toMatchObject({ x: 60, y: -50 });
  });
  it("falls back to defaults for bad values and clamps extremes", () => {
    expect(casteIconLayout(100, 100, { scale: "abc", offsetX: null })).toEqual(casteIconLayout(100, 100));
    expect(casteIconLayout(100, 100, { scale: 9999 }).size).toBe(95);
    expect(casteIconLayout(100, 100, { offsetY: -9999 }).y).toBe(-100);
  });
});
