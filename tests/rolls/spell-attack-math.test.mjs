import { describe, it, expect } from "vitest";
import { spellTargetSoak, spellDamageAfterSoak } from "../../module/rolls/spell-attack-math.mjs";

describe("spellDamageAfterSoak", () => {
  it("subtracts soak from raw damage", () => {
    expect(spellDamageAfterSoak({ raw: 8, soak: 3, hardness: 0, minimum: 1 }))
      .toEqual({ hardnessStops: false, pool: 5, minApplied: false });
  });
  it("never goes below the minimum (Overwhelming)", () => {
    expect(spellDamageAfterSoak({ raw: 4, soak: 10, minimum: 2 }).pool).toBe(2);
  });
  it("treats a minimum of 0 as 1 die", () => {
    expect(spellDamageAfterSoak({ raw: 4, soak: 10, minimum: 0 }).pool).toBe(1);
  });
  it("Hardness higher than raw damage stops the attack", () => {
    expect(spellDamageAfterSoak({ raw: 4, soak: 0, hardness: 5 }))
      .toEqual({ hardnessStops: true, pool: 0, minApplied: false });
  });
  it("Hardness equal to raw damage stops the attack (raw must be higher)", () => {
    expect(spellDamageAfterSoak({ raw: 5, soak: 2, hardness: 5 }))
      .toEqual({ hardnessStops: true, pool: 0, minApplied: false });
  });
  it("raw damage one above Hardness gets through", () => {
    expect(spellDamageAfterSoak({ raw: 6, soak: 2, hardness: 5 }))
      .toEqual({ hardnessStops: false, pool: 4, minApplied: false });
  });
  it("raw damage of 0 deals no damage", () => {
    expect(spellDamageAfterSoak({ raw: 0, soak: 0, minimum: 3 }))
      .toEqual({ hardnessStops: false, pool: 0, minApplied: false });
  });
  it("minApplied is true only when the minimum raised the pool", () => {
    expect(spellDamageAfterSoak({ raw: 4, soak: 10, minimum: 2 }).minApplied).toBe(true);
    expect(spellDamageAfterSoak({ raw: 4, soak: 10, minimum: 0 }).minApplied).toBe(true);
    expect(spellDamageAfterSoak({ raw: 8, soak: 3, minimum: 1 }).minApplied).toBe(false);
    expect(spellDamageAfterSoak({ raw: 4, soak: 2, minimum: 2 }).minApplied).toBe(false);
    expect(spellDamageAfterSoak({ raw: 4, soak: 0, hardness: 5, minimum: 2 }).minApplied).toBe(false);
    expect(spellDamageAfterSoak({ raw: 0, soak: 5, minimum: 2 }).minApplied).toBe(false);
  });
  it("tolerates bad input", () => {
    expect(spellDamageAfterSoak({ raw: "x", soak: undefined })).toEqual({ hardnessStops: false, pool: 0, minApplied: false });
    expect(spellDamageAfterSoak()).toEqual({ hardnessStops: false, pool: 0, minApplied: false });
  });
});

describe("spellTargetSoak", () => {
  const pc = {
    type: "character",
    system: {
      totalSoak: { bashing: 6, lethal: 4, aggravated: 2 },
      armorSoak: { bashing: 3, lethal: 3, aggravated: 0 },
      hardness: 2,
    },
  };
  const npc = {
    type: "npc",
    system: { combat: { soak: { bashing: 5, lethal: 3, aggravated: 1 }, hardness: 4 } },
  };

  it("reads character total soak and Hardness", () => {
    expect(spellTargetSoak(pc, "lethal")).toEqual({ soak: 4, hardness: 2 });
  });
  it("ignoresArmor drops the armor part of soak", () => {
    expect(spellTargetSoak(pc, "lethal", { ignoresArmor: true })).toEqual({ soak: 1, hardness: 2 });
  });
  it("reads NPC combat soak and Hardness", () => {
    expect(spellTargetSoak(npc, "bashing")).toEqual({ soak: 5, hardness: 4 });
  });
  it("aggravated damage ignores Hardness", () => {
    expect(spellTargetSoak(pc, "aggravated").hardness).toBe(0);
    expect(spellTargetSoak(npc, "aggravated").hardness).toBe(0);
  });
  it("applies attacker soak reduction by damage type", () => {
    const bonuses = { attackerSoakReductionBashing: 2, attackerSoakReductionLethal: 1 };
    expect(spellTargetSoak(pc, "bashing", { attackerBonuses: bonuses }).soak).toBe(4);
    expect(spellTargetSoak(pc, "lethal",  { attackerBonuses: bonuses }).soak).toBe(3);
    expect(spellTargetSoak(pc, "aggravated", { attackerBonuses: bonuses }).soak).toBe(2);
  });
  it("never returns negative soak", () => {
    expect(spellTargetSoak(pc, "aggravated", { ignoresArmor: true, attackerBonuses: {} }).soak).toBe(2);
    expect(spellTargetSoak({ type: "character", system: { totalSoak: { lethal: 1 }, armorSoak: { lethal: 3 } } },
      "lethal", { ignoresArmor: true }).soak).toBe(0);
  });
  it("unknown target types and missing data give 0 / 0", () => {
    expect(spellTargetSoak({ name: "token stub" }, "lethal")).toEqual({ soak: 0, hardness: 0 });
    expect(spellTargetSoak(null, "lethal")).toEqual({ soak: 0, hardness: 0 });
  });
});
