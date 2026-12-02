import { describe, it, expect } from "vitest";
import { computeXpCost } from "../../module/helpers/xp-costs.mjs";
import { canBypassMinAbility } from "../../module/helpers/ma-validation.mjs";

// The actor schema stores the ability as `martialArts`. Charm data uses either spelling
// ("martialarts" in most packs, "martialArts" in some). Both must find the actor field.
const actor = (exaltType, abilities) => ({ system: { exaltType, caste: "dawn", attributes: {}, abilities } });
const price = (a, ability) =>
  computeXpCost(a, { kind: "item", item: { type: "charm", name: "C", system: { ability, keywords: [] } } });

describe("Martial Arts charm pricing uses the real actor field (martialArts)", () => {
  for (const spelling of ["martialarts", "martialArts"]) {
    it(`infernal Favored MA charm (${spelling}) gets the Favored price`, () => {
      expect(price(actor("infernal", { martialArts: { caste: true } }), spelling).xp).toBe(8);
      expect(price(actor("infernal", {}), spelling).xp).toBe(10);
    });
    it(`terrestrial unfavored MA charm (${spelling}) costs 15, favored costs 10`, () => {
      expect(price(actor("terrestrial", {}), spelling).xp).toBe(15);
      expect(price(actor("terrestrial", { martialArts: { favored: true } }), spelling).xp).toBe(10);
    });
  }
});

describe("canBypassMinAbility with a Martial Arts charm", () => {
  it("finds the favored martialArts field for either spelling", () => {
    for (const spelling of ["martialarts", "martialArts"]) {
      const charm = { system: { keywords: ["Martial-ready"], ability: spelling } };
      expect(canBypassMinAbility({ system: { abilities: { martialArts: { favored: true } } } }, charm)).toBe(true);
      expect(canBypassMinAbility({ system: { abilities: { martialArts: {} } } }, charm)).toBe(false);
    }
  });
});
