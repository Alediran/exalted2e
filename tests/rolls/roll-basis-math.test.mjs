import { describe, it, expect } from "vitest";
import { computeRollBasis } from "../../module/rolls/roll-basis-math.mjs";

function makeActor({
  exaltType = "solar", essence = 3, attrs = {}, abilities = {}, charms = [],
  mounted = false, internal = 0, wound = 0, perceptionBonus = 0, clarity, effects = []
} = {}) {
  const attributes = {};
  for (const k of ["strength", "dexterity", "stamina", "charisma", "manipulation", "appearance",
    "perception", "intelligence", "wits"]) {
    attributes[k] = { value: attrs[k] ?? 0 };
  }
  return {
    name: "Test",
    flags: { exalted2e: { mountedOn: mounted ? "horse" : null } },
    system: {
      exaltType,
      essence: { value: essence },
      attributes,
      abilities,
      health: { woundPenalty: wound },
      bonuses: { perceptionBonus },
      clarityModifiers: clarity
    },
    items: charms.map(c => ({ type: "charm", system: c })),
    effects,
    internalPenaltyFor: (cat) => (cat === "physical" ? internal : 0)
  };
}

describe("computeRollBasis: ability and Ride cap", () => {
  const abilities = { melee: { value: 5 }, ride: { value: 2 }, archery: { value: 1 } };

  it("does not cap when not mounted", () => {
    const b = computeRollBasis(makeActor({ abilities, attrs: { dexterity: 3 } }), "dexterity", "melee");
    expect(b.abilityValue).toBe(5);
    expect(b.rideCapped).toBe(false);
    expect(b.pool).toBe(8);
  });

  it("caps to Ride when mounted", () => {
    const b = computeRollBasis(makeActor({ abilities, mounted: true, attrs: { dexterity: 3 } }), "dexterity", "melee");
    expect(b.abilityValue).toBe(2);
    expect(b.abilityRaw).toBe(5);
    expect(b.rideCapped).toBe(true);
    expect(b.rideVal).toBe(2);
    expect(b.pool).toBe(5);
  });

  it("does not flag a cap when the ability is already below Ride", () => {
    const b = computeRollBasis(makeActor({ abilities, mounted: true }), "dexterity", "archery");
    expect(b.abilityValue).toBe(1);
    expect(b.rideCapped).toBe(false);
  });

  it("never caps Ride itself", () => {
    const a = { ride: { value: 4 } };
    const b = computeRollBasis(makeActor({ abilities: a, mounted: true }), "dexterity", "ride");
    expect(b.abilityValue).toBe(4);
    expect(b.rideCapped).toBe(false);
  });

  it("effectiveAbilityValue overrides the ability value (and is still capped)", () => {
    const b = computeRollBasis(makeActor({ abilities }), "dexterity", "melee", { effectiveAbilityValue: 3 });
    expect(b.abilityValue).toBe(3);
    const m = computeRollBasis(makeActor({ abilities, mounted: true }), "dexterity", "melee", { effectiveAbilityValue: 3 });
    expect(m.abilityValue).toBe(2);
    expect(m.abilityRaw).toBe(3);
  });

  it("falls back to the ability default attribute then dexterity", () => {
    const a = makeActor({ abilities: { lore: { value: 1, defaultAttribute: "intelligence" } }, attrs: { intelligence: 4 } });
    expect(computeRollBasis(a, "", "lore").defaultAttr).toBe("intelligence");
    expect(computeRollBasis(a, "", "nothing").defaultAttr).toBe("dexterity");
  });
});

describe("computeRollBasis: specialties and pool", () => {
  it("filters specialties with empty names and picks the first value", () => {
    const abilities = { melee: { value: 3, specialties: [
      { name: "  ", value: 9 }, { name: "Swords", value: 2 }, { name: "", value: 1 }, { name: "Axes", value: 1 }
    ] } };
    const b = computeRollBasis(makeActor({ abilities }), "dexterity", "melee");
    expect(b.specialties.map(s => s.name)).toEqual(["Swords", "Axes"]);
    expect(b.selectedSpecialtyVal).toBe(2);
  });

  it("uses options.specialtyValue when given", () => {
    const abilities = { melee: { value: 3, specialties: [{ name: "Swords", value: 2 }] } };
    const b = computeRollBasis(makeActor({ abilities }), "dexterity", "melee", { specialtyValue: 1 });
    expect(b.selectedSpecialtyVal).toBe(1);
  });

  it("adds the Perception bonus only for perception", () => {
    const abilities = { awareness: { value: 2 } };
    const a = makeActor({ abilities, attrs: { perception: 3, wits: 3 }, perceptionBonus: 2 });
    expect(computeRollBasis(a, "perception", "awareness").rawPool).toBe(7);
    expect(computeRollBasis(a, "wits", "awareness").rawPool).toBe(5);
  });

  it("applies wound and internal physical penalties and clamps at 0", () => {
    const abilities = { melee: { value: 1 } };
    const a = makeActor({ abilities, attrs: { dexterity: 1, wits: 1 }, wound: -2, internal: 1 });
    const b = computeRollBasis(a, "dexterity", "melee");
    expect(b.poolPenaltyByAttr.dexterity).toBe(-3);
    expect(b.poolPenaltyByAttr.wits).toBe(-2);
    expect(b.pool).toBe(0);
  });
});

describe("computeRollBasis: Alchemical clarity", () => {
  const clarity = { socialPenalty: 2, mentalBonus: 1 };
  const abilities = { presence: { value: 3 }, melee: { value: 3 } };

  it("applies the social penalty only on social abilities", () => {
    const a = makeActor({ exaltType: "alchemical", abilities, clarity, attrs: { charisma: 3, wits: 3 } });
    const social = computeRollBasis(a, "charisma", "presence");
    expect(social.poolPenaltyByAttr.charisma).toBe(-2);
    const melee = computeRollBasis(a, "charisma", "melee");
    expect(melee.poolPenaltyByAttr.charisma).toBe(0);
  });

  it("adds the mental bonus on mental attributes", () => {
    const a = makeActor({ exaltType: "alchemical", abilities, clarity });
    const b = computeRollBasis(a, "wits", "melee");
    expect(b.poolPenaltyByAttr.wits).toBe(1);
    expect(b.poolPenaltyByAttr.strength).toBe(0);
  });

  it("ignores clarity for other exalt types", () => {
    const a = makeActor({ exaltType: "solar", abilities, clarity });
    const b = computeRollBasis(a, "charisma", "presence");
    expect(b.poolPenaltyByAttr.charisma).toBe(0);
  });
});

describe("computeRollBasis: Excellency caps", () => {
  const abilities = { melee: { value: 4, specialties: [{ name: "Swords", value: 2 }] } };
  const exc = [
    { excellency: "first", ability: "melee" },
    { excellency: "second", ability: "melee" }
  ];

  it("solar: attribute + ability, second is floor/2", () => {
    const b = computeRollBasis(makeActor({ abilities, charms: exc, attrs: { dexterity: 3 } }), "dexterity", "melee");
    expect(b.excellency).toEqual({ first: true, second: true, third: false });
    expect(b.firstExcMax).toBe(7);
    expect(b.secondExcMax).toBe(3);
    expect(b.firstExcMaxPerAttr).toBeNull();
    expect(b.isAttrBased).toBe(false);
  });

  it("terrestrial: ability + specialty, second is floor/2", () => {
    const a = makeActor({ exaltType: "terrestrial", abilities, charms: exc, attrs: { dexterity: 3 } });
    const b = computeRollBasis(a, "dexterity", "melee");
    expect(b.firstExcMax).toBe(6);
    expect(b.secondExcMax).toBe(3);
    const odd = computeRollBasis(a, "dexterity", "melee", { specialtyValue: 1 });
    expect(odd.firstExcMax).toBe(5);
    expect(odd.secondExcMax).toBe(2);
  });

  it("sidereal: Essence", () => {
    const b = computeRollBasis(makeActor({ exaltType: "sidereal", essence: 5, abilities, charms: exc }), "dexterity", "melee");
    expect(b.firstExcMax).toBe(5);
    expect(b.secondExcMax).toBe(2);
  });

  it("accepts a plain-number essence", () => {
    const a = makeActor({ exaltType: "sidereal", abilities });
    a.system.essence = 4;
    expect(computeRollBasis(a, "dexterity", "melee").firstExcMax).toBe(4);
  });

  it("mortal: everything zero and Excellencies off", () => {
    const b = computeRollBasis(makeActor({ exaltType: "mortal", abilities, charms: [...exc, { excellency: "third", ability: "melee" }], attrs: { dexterity: 3 } }), "dexterity", "melee");
    expect(b.excellency).toEqual({ first: false, second: false, third: false });
    expect(b.firstExcMax).toBe(0);
    expect(b.secondExcMax).toBe(0);
  });

  for (const type of ["alchemical", "lunar"]) {
    it(`${type}: attribute based with per-attribute caps (ceil for second)`, () => {
      const charms = [{ excellency: "first", ability: "dexterity" }, { excellency: "second", ability: "dexterity" }];
      const a = makeActor({ exaltType: type, abilities, charms, attrs: { dexterity: 3, strength: 5 } });
      const b = computeRollBasis(a, "dexterity", "melee");
      expect(b.isAttrBased).toBe(true);
      expect(b.excellency).toEqual({ first: true, second: true, third: false });
      expect(b.firstExcMax).toBe(3);
      expect(b.secondExcMax).toBe(1);
      expect(b.firstExcMaxPerAttr.strength).toBe(5);
      expect(b.secondExcMaxPerAttr.strength).toBe(3);
      expect(b.secondExcMaxPerAttr.dexterity).toBe(2);
      expect(b.excellencyPerAttr.dexterity.first).toBe(true);
      expect(b.excellencyPerAttr.strength.first).toBe(false);
      expect(b.masteryDiscount).toBe(0);
    });
  }
});

describe("computeRollBasis: Essence Flow and mastery", () => {
  const abilities = { melee: { value: 3 }, archery: { value: 3 } };

  it("detects Essence Flow for the ability only", () => {
    const a = makeActor({ abilities, charms: [{ essenceFlow: true, ability: "melee" }] });
    expect(computeRollBasis(a, "dexterity", "melee").essenceFlowActive).toBe(true);
    expect(computeRollBasis(a, "dexterity", "archery").essenceFlowActive).toBe(false);
  });

  it("is off for attribute-based exalts", () => {
    const a = makeActor({ exaltType: "lunar", abilities, charms: [{ essenceFlow: true, ability: "melee" }] });
    expect(computeRollBasis(a, "dexterity", "melee").essenceFlowActive).toBe(false);
  });

  it("reads the mastery discount (floor of commitment/2)", () => {
    const ae = { disabled: false, flags: { exalted2e: { masteryAbility: "melee", masteryCommitment: 5 } } };
    const a = makeActor({ abilities, effects: { find: (fn) => [ae].find(fn) } });
    expect(computeRollBasis(a, "dexterity", "melee").masteryDiscount).toBe(2);
    expect(computeRollBasis(a, "dexterity", "archery").masteryDiscount).toBe(0);
  });

  it("returns the default flavor key", () => {
    expect(computeRollBasis(makeActor({ abilities }), "dexterity", "melee").defaultFlavor).toBe("dexterity + melee");
  });
});

import { parseAbilityChoice, initialAbilityChoiceKey, buildAbilityChoices, buildBasisByAbility }
  from "../../module/rolls/roll-basis-math.mjs";

describe("ability choice helpers", () => {
  it("parseAbilityChoice splits composite keys", () => {
    expect(parseAbilityChoice("melee")).toEqual({ ability: "melee", variant: null });
    expect(parseAbilityChoice("craft:base")).toEqual({ ability: "craft", variant: "base" });
    expect(parseAbilityChoice("craft:2")).toEqual({ ability: "craft", variant: "2" });
  });
  it("initialAbilityChoiceKey only composes for craft", () => {
    expect(initialAbilityChoiceKey("melee", "1")).toBe("melee");
    expect(initialAbilityChoiceKey("craft", "base")).toBe("craft:base");
    expect(initialAbilityChoiceKey("craft", "0")).toBe("craft:0");
    expect(initialAbilityChoiceKey("craft", undefined)).toBe("craft");
  });
  const keys = ["archery", "craft", "melee"];
  const label = k => `L:${k}`;
  it("buildAbilityChoices expands craft variants for characters", () => {
    const actor = { type: "character", system: { abilities: { craft: { name: "", variants: [{ name: "Smith" }, { name: "" }] } } } };
    expect(buildAbilityChoices(actor, label, keys, "Craft").map(c => [c.value, c.label])).toEqual([
      ["archery", "L:archery"], ["craft:base", "Craft"], ["craft:0", "Craft: Smith"],
      ["craft:1", "Craft: Craft"], ["melee", "L:melee"]
    ]);
  });
  it("buildAbilityChoices prefixes Craft to the base name and plain craft for NPCs", () => {
    const c = { type: "character", system: { abilities: { craft: { name: "Weaving", variants: [] } } } };
    expect(buildAbilityChoices(c, label, keys, "Craft")[1]).toEqual({ value: "craft:base", label: "Craft: Weaving" });
    const n = { type: "npc", system: { abilities: { craft: { variants: [{ name: "x" }] } } } };
    expect(buildAbilityChoices(n, label, keys, "Craft").map(x => x.value)).toEqual(["archery", "craft", "melee"]);
  });
  it("buildBasisByAbility uses variant values for craft", () => {
    const actor = makeActor({ attrs: { intelligence: 2 }, abilities: {
      craft: { value: 3, variants: [{ name: "Smith", value: 5 }], specialties: [] },
      melee: { value: 4, specialties: [] } } });
    actor.type = "character";
    const ch = [{ value: "melee", label: "M" }, { value: "craft:base", label: "C" }, { value: "craft:0", label: "CS" }];
    const m = buildBasisByAbility(actor, "intelligence", ch);
    expect(m.melee.abilityValue).toBe(4);
    expect(m["craft:base"].abilityValue).toBe(3);
    expect(m["craft:0"].abilityValue).toBe(5);
    expect(m["craft:0"].pool).toBe(7);
    expect(m["craft:0"].abilityLabel).toBe("CS");
  });
});
