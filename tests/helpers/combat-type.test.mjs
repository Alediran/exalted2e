import { describe, it, expect } from "vitest";
import { COMBAT_TYPES, normalizeCombatType, joinRollLabelKey, canAddCombatant } from "../../module/helpers/combat-type.mjs";

describe("combat type helpers", () => {
  it("normalizes unknown values to physical", () => {
    expect(normalizeCombatType(undefined)).toBe("physical");
    expect(normalizeCombatType("bogus")).toBe("physical");
    for (const t of COMBAT_TYPES) expect(normalizeCombatType(t)).toBe(t);
  });
  it("social combat uses Join Debate", () => {
    expect(joinRollLabelKey("social")).toBe("EX2E.JoinDebate");
    expect(joinRollLabelKey("physical")).toBe("EX2E.JoinBattle");
    expect(joinRollLabelKey(undefined)).toBe("EX2E.JoinBattle");
  });
  it("units only join mass combats", () => {
    expect(canAddCombatant("mass", "unit")).toBe(true);
    expect(canAddCombatant("physical", "unit")).toBe(false);
    expect(canAddCombatant(undefined, "unit")).toBe(false);
    expect(canAddCombatant("social", "unit")).toBe(false);
    expect(canAddCombatant("physical", "character")).toBe(true);
  });
});
