import { describe, it, expect } from "vitest";
import * as M from "../../module/rolls/charm-passive-math.mjs";

const perm = (system) => ({ type: "charm", system: { duration: "permanent", ...system } });
const toggled = (system, active = true) => ({ type: "charm", system: { duration: "indefinite", active, ...system } });
const actor = (...items) => ({ items });

// [function, system field, sample numeric value]
const SUMS = [
  ["aggregateMinimumDamageReductionFromCharms", "minimumDamageReduction"],
  ["aggregateCombatDiceBonusFromCharms", "combatDiceBonus"],
  ["getPostSoakDamageReductionPerMoteFromCharms", "postSoakDamageReductionPerMote"],
  ["aggregateDVPenaltyReductionFromCharms", "dvPenaltyReduction"],
  ["aggregateOnslaughtPenaltyReductionFromCharms", "onslaughtPenaltyReduction"],
  ["aggregateMentalDVBonusFromCharms", "mentalDVBonus"],
  ["aggregateJoinBattleSuccessBonusFromCharms", "joinBattleSuccessBonus"],
];

describe.each(SUMS)("%s", (fn, field) => {
  it("sums permanent and toggled-on charms, ignoring inactive, non-charm and missing values", () => {
    const a = actor(
      perm({ [field]: 2 }),
      toggled({ [field]: 3 }),
      toggled({ [field]: 10 }, false),
      { type: "weapon", system: { duration: "permanent", [field]: 50 } },
      perm({})
    );
    expect(M[fn](a)).toBe(5);
  });
  it("is 0 for an actor with no items", () => {
    expect(M[fn]({})).toBe(0);
    expect(M[fn](actor())).toBe(0);
  });
});

const FLAGS = [
  ["hasUpgradeWeaponRangeFromCharms", "upgradeWeaponRange", true],
  ["hasOnslaughtToDVPenaltyFromCharms", "onslaughtToDVPenalty", true],
  ["hasShapingImmunityFromCharms", "shapingImmunity", true],
  ["hasAutomaticKnockdownFromCharms", "automaticKnockdown", true],
  ["hasDetectDematerializedFromCharms", "detectDematerialized", true],
  ["hasLimitBreakInfluenceImmunityFromCharms", "limitBreakInfluenceImmunity", true],
  ["hasFirstAttackUnexpectedFromCharms", "firstAttackUnexpected", true],
  ["hasMeleeRangeExtensionFromCharms", "meleeRangeExtension", true],
];

describe.each(FLAGS)("%s", (fn, field, val) => {
  it("true when a passively-active charm sets the flag", () => {
    expect(M[fn](actor(perm({ [field]: val })))).toBe(true);
    expect(M[fn](actor(toggled({ [field]: val })))).toBe(true);
  });
  it("false for inactive charms, other charms, non-charm items and empty actors", () => {
    expect(M[fn](actor(toggled({ [field]: val }, false), perm({})))).toBe(false);
    expect(M[fn](actor({ type: "weapon", system: { duration: "permanent", [field]: val } }))).toBe(false);
    expect(M[fn]({})).toBe(false);
  });
});

describe("hasUpgradeWeaponRangeFromCharms strictness", () => {
  it("requires exactly true", () => {
    expect(M.hasUpgradeWeaponRangeFromCharms(actor(perm({ upgradeWeaponRange: "yes" })))).toBe(false);
  });
});

describe("getMajesticResistanceTypeFromCharms", () => {
  it("returns the first active charm's value, skipping inactive ones", () => {
    const a = actor(toggled({ majesticResistanceType: "parrylike" }, false), perm({ majesticResistanceType: "dodgelike" }), perm({ majesticResistanceType: "parrylike" }));
    expect(M.getMajesticResistanceTypeFromCharms(a)).toBe("dodgelike");
  });
  it("null when none", () => {
    expect(M.getMajesticResistanceTypeFromCharms(actor(perm({})))).toBeNull();
    expect(M.getMajesticResistanceTypeFromCharms({})).toBeNull();
  });
});

describe("getAddAppearanceDiceFromCharms", () => {
  it("returns Appearance when an active charm grants it", () => {
    const a = { items: [perm({ addAppearanceDice: true })], system: { attributes: { appearance: { value: 4 } } } };
    expect(M.getAddAppearanceDiceFromCharms(a)).toBe(4);
  });
  it("0 when appearance missing, flag off, or charm inactive", () => {
    expect(M.getAddAppearanceDiceFromCharms({ items: [perm({ addAppearanceDice: true })] })).toBe(0);
    expect(M.getAddAppearanceDiceFromCharms({ items: [perm({})], system: { attributes: { appearance: { value: 4 } } } })).toBe(0);
    expect(M.getAddAppearanceDiceFromCharms({ items: [toggled({ addAppearanceDice: true }, false)], system: { attributes: { appearance: { value: 4 } } } })).toBe(0);
    expect(M.getAddAppearanceDiceFromCharms({})).toBe(0);
  });
});

describe("aggregateCoDRawDamageReductionFromCharms", () => {
  it("sums evaluated formulas of active charms; skips blank ones", () => {
    const a = actor(
      perm({ creatureOfDarknessRawDamageReduction: "3" }),
      toggled({ creatureOfDarknessRawDamageReduction: 2 }),
      toggled({ creatureOfDarknessRawDamageReduction: "9" }, false),
      perm({ creatureOfDarknessRawDamageReduction: "" })
    );
    expect(M.aggregateCoDRawDamageReductionFromCharms(a)).toBe(5);
    expect(M.aggregateCoDRawDamageReductionFromCharms({})).toBe(0);
  });
});

describe("hasMakesAttackUnexpectedFromItems", () => {
  it("true if any item flags it", () => {
    expect(M.hasMakesAttackUnexpectedFromItems([{ system: {} }, { system: { makesAttackUnexpected: true } }])).toBe(true);
  });
  it("false for none, empty, or undefined", () => {
    expect(M.hasMakesAttackUnexpectedFromItems([{ system: {} }])).toBe(false);
    expect(M.hasMakesAttackUnexpectedFromItems([])).toBe(false);
    expect(M.hasMakesAttackUnexpectedFromItems(undefined)).toBe(false);
  });
});

describe("getDVPenaltyIgnoreFromCharms", () => {
  it("tracks dodge and parry independently across charms", () => {
    expect(M.getDVPenaltyIgnoreFromCharms(actor(perm({ ignoreDVPenalties: { dodge: true } })))).toEqual({ dodge: true, parry: false });
    expect(M.getDVPenaltyIgnoreFromCharms(actor(perm({ ignoreDVPenalties: { parry: true } })))).toEqual({ dodge: false, parry: true });
    expect(M.getDVPenaltyIgnoreFromCharms(actor(perm({ ignoreDVPenalties: { dodge: true } }), toggled({ ignoreDVPenalties: { parry: true } }), perm({})))).toEqual({ dodge: true, parry: true });
  });
  it("ignores inactive charms and defaults to false", () => {
    expect(M.getDVPenaltyIgnoreFromCharms(actor(toggled({ ignoreDVPenalties: { dodge: true, parry: true } }, false)))).toEqual({ dodge: false, parry: false });
    expect(M.getDVPenaltyIgnoreFromCharms({})).toEqual({ dodge: false, parry: false });
  });
});

describe("getIntimacyProtectionFromCharms", () => {
  it("collects entries with a description from active charms", () => {
    const a = actor(
      perm({ intimacyProtection: [{ description: "A" }, { description: "" }, null, { description: "B" }] }),
      toggled({ intimacyProtection: [{ description: "C" }] }),
      toggled({ intimacyProtection: [{ description: "X" }] }, false)
    );
    expect(M.getIntimacyProtectionFromCharms(a).map(e => e.description)).toEqual(["A", "B", "C"]);
    expect(M.getIntimacyProtectionFromCharms({})).toEqual([]);
  });
});

describe("getRangeMultiplierFromCharms", () => {
  it("returns the maximum multiplier among active charms, minimum 1", () => {
    expect(M.getRangeMultiplierFromCharms(actor(perm({ rangeMultiplier: 2 }), toggled({ rangeMultiplier: 3 }), toggled({ rangeMultiplier: 9 }, false), perm({})))).toBe(3);
    expect(M.getRangeMultiplierFromCharms(actor(perm({ rangeMultiplier: 0.5 })))).toBe(1);
    expect(M.getRangeMultiplierFromCharms({})).toBe(1);
  });
});

describe("aggregateDVBonusFormulaFromCharms (formula branches)", () => {
  it("evaluates dodge/parry formulas when dvBonus is enabled and the top-level formula for both tracks", () => {
    const a = {
      getRollData: () => ({}),
      items: [
        perm({ dvBonus: { enabled: true, dodgeBonusFormula: "2", parryBonusFormula: "1" } }),
        perm({ dvBonus: { enabled: false, dodgeBonusFormula: "9", parryBonusFormula: "9" } }),
        toggled({ dvBonusFormula: "3" }),
        toggled({ dvBonusFormula: "50" }, false),
        perm({ dvBonus: { enabled: true } })
      ]
    };
    expect(M.aggregateDVBonusFormulaFromCharms(a)).toEqual({ dodgeBonus: 5, parryBonus: 4 });
  });
  it("works without getRollData", () => {
    expect(M.aggregateDVBonusFormulaFromCharms({ items: [perm({ dvBonusFormula: "1" })] })).toEqual({ dodgeBonus: 1, parryBonus: 1 });
  });
});
