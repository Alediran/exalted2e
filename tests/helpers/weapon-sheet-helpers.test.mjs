import { describe, it, expect } from "vitest";
import { addUniqueTag, resolveWeaponTab } from "../../module/helpers/weapon-sheet-helpers.mjs";

describe("addUniqueTag", () => {
  it("appends a new tag and returns a new array", () => {
    const tags = ["Melee"];
    const out = addUniqueTag(tags, "Piercing");
    expect(out).toEqual(["Melee", "Piercing"]);
    expect(tags).toEqual(["Melee"]);
  });
  it("returns null for a duplicate", () => {
    expect(addUniqueTag(["Melee"], "Melee")).toBeNull();
  });
  it("returns null for an empty or missing tag", () => {
    expect(addUniqueTag(["Melee"], "")).toBeNull();
    expect(addUniqueTag(["Melee"], undefined)).toBeNull();
  });
  it("accepts a missing list", () => {
    expect(addUniqueTag(undefined, "Melee")).toEqual(["Melee"]);
  });
});

describe("resolveWeaponTab", () => {
  it("keeps a valid tab", () => {
    expect(resolveWeaponTab("tabDescription", false)).toBe("tabDescription");
    expect(resolveWeaponTab("tabArtifact", true)).toBe("tabArtifact");
  });
  it("falls back to Modes when Artifact is active but the weapon is not an artifact", () => {
    expect(resolveWeaponTab("tabArtifact", false)).toBe("tabModes");
  });
  it("falls back to Modes for an unknown or missing tab", () => {
    expect(resolveWeaponTab("nope", true)).toBe("tabModes");
    expect(resolveWeaponTab(undefined, true)).toBe("tabModes");
  });
});

import { effectiveWeaponType, modeFieldVisibility } from "../../module/helpers/weapon-sheet-helpers.mjs";

describe("effectiveWeaponType", () => {
  it("uses the stored type", () => {
    expect(effectiveWeaponType({ weaponType: "ranged", range: 0 })).toBe("ranged");
    expect(effectiveWeaponType({ weaponType: "melee", range: 50 })).toBe("melee");
  });
  it("guesses from range when the type is unset", () => {
    expect(effectiveWeaponType({ weaponType: "", range: 30 })).toBe("ranged");
    expect(effectiveWeaponType({ range: 0 })).toBe("melee");
    expect(effectiveWeaponType(undefined)).toBe("melee");
  });
});

describe("modeFieldVisibility", () => {
  it("melee hides Range and shows the rest", () => {
    expect(modeFieldVisibility({ weaponType: "melee", range: 0 })).toEqual({
      type: "melee", range: false, martialArts: false, defense: true, shieldTag: true, shieldMobility: true, overwhelming: true
    });
  });
  it("ranged hides Defense, Shield and Overwhelming and shows Range", () => {
    expect(modeFieldVisibility({ weaponType: "ranged", defense: 0, shieldTag: 0, shieldMobility: 0, overwhelming: 1, tags: [] })).toEqual({
      type: "ranged", range: true, martialArts: false, defense: false, shieldTag: false, shieldMobility: false, overwhelming: false
    });
  });
  it("keeps Shield and Overwhelming visible when they hold data, but never Defense on Ranged", () => {
    const v = modeFieldVisibility({ weaponType: "ranged", defense: -1, shieldTag: 1, overwhelming: 3 });
    expect(v.defense).toBe(false);
    expect(v.shieldTag).toBe(true);
    expect(v.overwhelming).toBe(true);
    expect(modeFieldVisibility({ weaponType: "melee", range: 20 }).range).toBe(true);
  });
  it("keeps Overwhelming visible when the tag is present", () => {
    expect(modeFieldVisibility({ weaponType: "ranged", overwhelming: 1, tags: ["Overwhelming"] }).overwhelming).toBe(true);
  });
});

describe("modeFieldVisibility martial arts", () => {
  it("shows Min Martial Arts only with the tag", () => {
    expect(modeFieldVisibility({ tags: [] }).martialArts).toBe(false);
    expect(modeFieldVisibility({ tags: ["Martial Arts"] }).martialArts).toBe(true);
    expect(modeFieldVisibility({ tags: [], minMartialArts: 2 }).martialArts).toBe(false);
  });
});

import { isRangedOnly } from "../../module/helpers/weapon-sheet-helpers.mjs";
describe("isRangedOnly", () => {
  it("is true when every mode is ranged, by type or by range", () => {
    expect(isRangedOnly([{ weaponType: "ranged" }])).toBe(true);
    expect(isRangedOnly([{ weaponType: "", range: 50 }])).toBe(true);
  });
  it("is false for melee, mixed and empty weapons", () => {
    expect(isRangedOnly([{ weaponType: "melee" }])).toBe(false);
    expect(isRangedOnly([{ weaponType: "ranged" }, { weaponType: "melee" }])).toBe(false);
    expect(isRangedOnly([])).toBe(false);
    expect(isRangedOnly(undefined)).toBe(false);
  });
});
