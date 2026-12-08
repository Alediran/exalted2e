// tests/rolls/damage-roll-math.test.mjs
import { describe, it, expect } from "vitest";
import { computeDamageRollPool, tallyDamageDice, damageTypeLabelFor } from "../../module/rolls/attack-math.mjs";

describe("computeDamageRollPool", () => {
  const base = { damagePool: 10, soak: 3, overwhelming: 0, minimumDamage: 0 };

  it("subtracts soak from the pool", () => {
    expect(computeDamageRollPool(base)).toEqual({ damagePool: 10, scaledPostSoakPool: 7 });
  });
  it("adds the raw damage bonus before soak", () => {
    expect(computeDamageRollPool({ ...base, rawDamageBonus: 2 })).toEqual({ damagePool: 12, scaledPostSoakPool: 9 });
  });
  it("floors the pool at Overwhelming", () => {
    expect(computeDamageRollPool({ ...base, soak: 9, overwhelming: 3 }).scaledPostSoakPool).toBe(3);
  });
  it("floors the pool at the minimum damage, less the defender's reduction", () => {
    expect(computeDamageRollPool({ ...base, soak: 20, minimumDamage: 4 }).scaledPostSoakPool).toBe(4);
    expect(computeDamageRollPool({ ...base, soak: 20, minimumDamage: 4, defenderMinDamageReduction: 3 }).scaledPostSoakPool).toBe(1);
    expect(computeDamageRollPool({ ...base, soak: 20, minimumDamage: 4, defenderMinDamageReduction: 9 }).scaledPostSoakPool).toBe(0);
  });
  it("ignores soak when ignoreSoak is set", () => {
    expect(computeDamageRollPool({ ...base, ignoreSoak: true }).scaledPostSoakPool).toBe(10);
  });
  it("scales by the post-soak multiplier (floored) then subtracts the defender's reduction", () => {
    expect(computeDamageRollPool({ ...base, postSoakDamageMultiplier: 1.5 }).scaledPostSoakPool).toBe(10); // floor(7*1.5)
    expect(computeDamageRollPool({ ...base, defenderPostSoakReduction: 2 }).scaledPostSoakPool).toBe(5);
    expect(computeDamageRollPool({ ...base, defenderPostSoakReduction: 99 }).scaledPostSoakPool).toBe(0);
  });
  it("applies the Creature of Darkness reduction before soak, clamped at 0, only when asked", () => {
    expect(computeDamageRollPool({ ...base, applyCoD: true, codReduction: 4 })).toEqual({ damagePool: 6, scaledPostSoakPool: 3 });
    expect(computeDamageRollPool({ ...base, applyCoD: true, codReduction: 40 }).damagePool).toBe(0);
    expect(computeDamageRollPool({ ...base, applyCoD: false, codReduction: 4 }).damagePool).toBe(10);
  });
  it("keeps a negative pool when no CoD clamp applies (same as the card)", () => {
    expect(computeDamageRollPool({ damagePool: -2, soak: 0 }).damagePool).toBe(-2);
  });
});

describe("tallyDamageDice", () => {
  it("counts 7-9 as 1, 10 as 2, and tags each die", () => {
    const out = tallyDamageDice([10, 9, 7, 6, 1, 3]);
    expect(out.rawDamage).toBe(4);
    expect(out.diceDetails).toEqual([
      { face: 10, succs: 2, cls: "double-success" },
      { face: 9,  succs: 1, cls: "success" },
      { face: 7,  succs: 1, cls: "success" },
      { face: 6,  succs: 0, cls: "miss" },
      { face: 1,  succs: 0, cls: "one" },
      { face: 3,  succs: 0, cls: "miss" },
    ]);
  });
  it("multiplies each success by the damage success multiplier", () => {
    const out = tallyDamageDice([10, 8, 2], 2);
    expect(out.rawDamage).toBe(6);
    expect(out.diceDetails[0].succs).toBe(4);
    expect(out.diceDetails[1].succs).toBe(2);
  });
  it("returns zero for no dice", () => {
    expect(tallyDamageDice([])).toEqual({ rawDamage: 0, diceDetails: [] });
  });
});

describe("damageTypeLabelFor", () => {
  it("maps types to one letter", () => {
    expect(damageTypeLabelFor("lethal")).toBe("L");
    expect(damageTypeLabelFor("aggravated")).toBe("A");
    expect(damageTypeLabelFor("bashing")).toBe("B");
    expect(damageTypeLabelFor(undefined)).toBe("B");
  });
});
