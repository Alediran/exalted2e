import { describe, it, expect } from "vitest";
import { defaultNewCharmAbility } from "../../module/helpers/charm-defaults.mjs";

describe("defaultNewCharmAbility", () => {
  it("defaults a new charm on a Lunar or Alchemical to strength", () => {
    expect(defaultNewCharmAbility("lunar", { name: "New", type: "charm" })).toBe("strength");
    expect(defaultNewCharmAbility("alchemical", { system: {} })).toBe("strength");
  });
  it("keeps an ability that the source data already names", () => {
    expect(defaultNewCharmAbility("lunar", { system: { ability: "dexterity" } })).toBeNull();
    expect(defaultNewCharmAbility("alchemical", { system: { ability: "melee" } })).toBeNull();
  });
  it("leaves ability-based exalts on the schema default", () => {
    expect(defaultNewCharmAbility("solar", { system: {} })).toBeNull();
    expect(defaultNewCharmAbility("abyssal", undefined)).toBeNull();
    expect(defaultNewCharmAbility(undefined, {})).toBeNull();
  });
});
