import { describe, it, expect } from "vitest";
import { parseAfflictionDamage, poisonNetDamage, damageTypeLabel } from "../../module/combat/affliction-math.mjs";

describe("parseAfflictionDamage", () => {
  it("reads a leading integer; else 0", () => {
    expect(parseAfflictionDamage("3")).toBe(3);
    expect(parseAfflictionDamage("3 lethal")).toBe(3);
    expect(parseAfflictionDamage("")).toBe(0);
    expect(parseAfflictionDamage("abc")).toBe(0);
    expect(parseAfflictionDamage(undefined)).toBe(0);
  });
});

describe("poisonNetDamage", () => {
  it("subtracts successes, floored at 0", () => {
    expect(poisonNetDamage(5, 2)).toBe(3);
    expect(poisonNetDamage(2, 5)).toBe(0);
    expect(poisonNetDamage(4, 0)).toBe(4);
  });
});

describe("damageTypeLabel", () => {
  const i18n = { localize: key => `L(${key})` };

  it("maps each damage type to its EX2E label key", () => {
    expect(damageTypeLabel("bashing", i18n)).toBe("L(EX2E.DamageBashing)");
    expect(damageTypeLabel("lethal", i18n)).toBe("L(EX2E.DamageLethal)");
    expect(damageTypeLabel("aggravated", i18n)).toBe("L(EX2E.DamageAggravated)");
  });

  it("returns the raw value for an unknown type and '' for undefined", () => {
    expect(damageTypeLabel("fire", i18n)).toBe("fire");
    expect(damageTypeLabel(undefined, i18n)).toBe("");
  });
});
