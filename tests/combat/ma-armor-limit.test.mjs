import { describe, it, expect } from "vitest";
import {
  armorWeightClass,
  isArmorWithinLimit,
  armorViolations,
} from "../../module/helpers/ma-validation.mjs";

const armor = (name, mobilityPenalty, extra = {}) => ({
  name, type: "armor", system: { mobilityPenalty, equipped: true, slot: "armor", ...extra },
});
const style = (name, limit) => ({ name, type: "martialartsstyle", system: { armor: limit } });
const actor = (items) => ({ items: { filter: fn => items.filter(fn) } });

describe("armorWeightClass", () => {
  it("maps mobility penalty to light, medium, heavy", () => {
    expect(armorWeightClass(armor("a", 0))).toBe("light");
    expect(armorWeightClass(armor("a", -1))).toBe("medium");
    expect(armorWeightClass(armor("a", -2))).toBe("heavy");
    expect(armorWeightClass(armor("a", -3))).toBe("heavy");
  });
});

describe("isArmorWithinLimit", () => {
  it("allows equal or lighter armor", () => {
    expect(isArmorWithinLimit("light", "medium")).toBe(true);
    expect(isArmorWithinLimit("medium", "medium")).toBe(true);
    expect(isArmorWithinLimit("heavy", "medium")).toBe(false);
    expect(isArmorWithinLimit("light", "none")).toBe(false);
    expect(isArmorWithinLimit("heavy", "heavy")).toBe(true);
  });
});

describe("armorViolations", () => {
  it("reports worn armor above the limit of each owned style", () => {
    const a = actor([armor("Breastplate", -2), style("Crane Style", "light"), style("Tiger Style", "heavy")]);
    expect(armorViolations(a)).toEqual([
      { style: "Crane Style", limit: "light", armor: "Breastplate", weight: "heavy" },
    ]);
  });
  it("ignores armor that is not equipped or not body armor", () => {
    const a = actor([
      armor("Plate", -2, { equipped: false }),
      armor("Helm", -2, { slot: "head" }),
      style("Crane Style", "none"),
    ]);
    expect(armorViolations(a)).toEqual([]);
  });
  it("can limit the check to one style", () => {
    const a = actor([armor("Mail", -1), style("Crane Style", "light"), style("Tiger Style", "none")]);
    expect(armorViolations(a, "tiger style").map(v => v.style)).toEqual(["Tiger Style"]);
  });
  it("none rejects any body armor, including light", () => {
    const a = actor([armor("Jerkin", 0), style("Crane Style", "none")]);
    expect(armorViolations(a)).toHaveLength(1);
  });
});
