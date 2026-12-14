import { describe, it, expect } from "vitest";
import { modeAbilityKey, specialtiesForMode } from "../../module/rolls/attack-specialty-math.mjs";

const abil = (melee = 3, archery = 2, thrown = 1, martialArts = 0) => ({
  melee: { value: melee }, archery: { value: archery }, thrown: { value: thrown }, martialArts: { value: martialArts },
});

describe("modeAbilityKey", () => {
  it("melee when range is 0", () => {
    expect(modeAbilityKey({ effectiveRange: 0, tags: [] }, { abilities: abil() })).toBe("melee");
  });
  it("thrown when ranged with the Thrown tag", () => {
    expect(modeAbilityKey({ effectiveRange: 10, tags: ["Thrown"] }, { abilities: abil() })).toBe("thrown");
  });
  it("archery when ranged without Thrown", () => {
    expect(modeAbilityKey({ effectiveRange: 50, tags: [] }, { abilities: abil() })).toBe("archery");
  });
  it("Natural forces martialArts", () => {
    expect(modeAbilityKey({ effectiveRange: 0, tags: ["Natural"] }, { abilities: abil(5, 0, 0, 0) })).toBe("martialArts");
  });
  it("Martial Arts tag uses MA only when higher than the base ability", () => {
    const mode = { effectiveRange: 0, tags: ["Martial Arts"] };
    expect(modeAbilityKey(mode, { abilities: abil(3, 0, 0, 4) })).toBe("martialArts");
    expect(modeAbilityKey(mode, { abilities: abil(3, 0, 0, 3) })).toBe("melee");
  });
  it("tolerates missing tags and abilities", () => {
    expect(modeAbilityKey({ effectiveRange: 0 }, { abilities: {} })).toBe("melee");
  });
});

describe("specialtiesForMode", () => {
  const actor = (specs) => ({ system: { abilities: { ...abil(), melee: { value: 3, specialties: specs } } } });
  const mode = { effectiveRange: 0, tags: [] };

  it("returns named specialties with values", () => {
    const a = actor([{ name: "Swords", value: 1 }, { name: "Axes", value: 2 }]);
    expect(specialtiesForMode(a, mode)).toEqual([{ name: "Swords", value: 1 }, { name: "Axes", value: 2 }]);
  });
  it("drops blank names and defaults a missing value to 1", () => {
    const a = actor([{ name: "  ", value: 1 }, { name: "" }, { name: "Spears" }]);
    expect(specialtiesForMode(a, mode)).toEqual([{ name: "Spears", value: 1 }]);
  });
  it("is empty for an instant charm weapon", () => {
    expect(specialtiesForMode(actor([{ name: "Swords", value: 1 }]), mode, { instant: true })).toEqual([]);
  });
  it("is empty for an area attack", () => {
    expect(specialtiesForMode(actor([{ name: "Swords", value: 1 }]), mode, { isAreaAttack: true })).toEqual([]);
  });
  it("is empty when the ability has no specialties or is missing", () => {
    expect(specialtiesForMode({ system: { abilities: {} } }, mode)).toEqual([]);
    expect(specialtiesForMode(actor(undefined), mode)).toEqual([]);
  });
  it("reads the Martial Arts list when the mode resolves to it", () => {
    const a = { system: { abilities: { ...abil(1, 0, 0, 3), martialArts: { value: 3, specialties: [{ name: "Throws", value: 1 }] } } } };
    expect(specialtiesForMode(a, { effectiveRange: 0, tags: ["Natural"] })).toEqual([{ name: "Throws", value: 1 }]);
  });
});
