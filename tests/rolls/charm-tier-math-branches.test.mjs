import { describe, it, expect } from "vitest";
import { passesGate, _qualifyingTiers, mergeEffects } from "../../module/rolls/charm-tier-math.mjs";

const actor = (o = {}) => ({ system: { essence: { value: 3 }, abilities: { melee: { value: 4 } }, attributes: { strength: { value: 2 } }, ...o } });
const charm = (o = {}) => ({ system: { ability: "melee", purchaseLevel: 1, upgradeTiers: [], ...o } });

describe("passesGate", () => {
  it("tier with no gate conditions never fires when autoApply", () => {
    expect(passesGate({ autoApply: true }, actor(), charm())).toBe(false);
  });
  it("essence gate: any-mode vs all-mode", () => {
    const t = { autoApply: true, essenceRequired: 3, abilityGate: { min: 5 } };
    expect(passesGate(t, actor(), charm())).toBe(true);
    expect(passesGate({ ...t, gateRequiresAll: true }, actor(), charm())).toBe(false);
    expect(passesGate({ ...t, abilityGate: { min: 4 }, gateRequiresAll: true }, actor(), charm())).toBe(true);
  });
  it("essence gate fails when essence too low or missing", () => {
    expect(passesGate({ autoApply: true, essenceRequired: 4 }, actor(), charm())).toBe(false);
    expect(passesGate({ autoApply: true, essenceRequired: 1 }, { system: {} }, charm())).toBe(false);
  });
  it("attribute gate uses charm.system.ability as attribute key", () => {
    const c = charm({ ability: "strength" });
    expect(passesGate({ autoApply: true, attributeGate: { min: 2 } }, actor(), c)).toBe(true);
    expect(passesGate({ autoApply: true, attributeGate: { min: 3 } }, actor(), c)).toBe(false);
  });
  it("ability/attribute gates are ignored when charm has no ability key", () => {
    expect(passesGate({ autoApply: true, abilityGate: { min: 1 }, attributeGate: { min: 1 } }, actor(), charm({ ability: "" }))).toBe(false);
  });
  it("non-autoApply tier checks purchase level (default required 2)", () => {
    expect(passesGate({}, actor(), charm({ purchaseLevel: 1 }))).toBe(false);
    expect(passesGate({}, actor(), charm({ purchaseLevel: 2 }))).toBe(true);
    expect(passesGate({ purchaseLevelRequired: 3 }, actor(), charm({ purchaseLevel: 2 }))).toBe(false);
    expect(passesGate({}, actor(), { system: {} })).toBe(false);
  });
});

describe("_qualifyingTiers", () => {
  it("empty without actor or tiers", () => {
    expect(_qualifyingTiers(null, charm())).toEqual({ passive: [], active: [] });
    expect(_qualifyingTiers(actor(), charm())).toEqual({ passive: [], active: [] });
  });
  it("splits qualifying tiers into passive/active, preferring toObject()", () => {
    const tiers = [
      { autoApply: true, essenceRequired: 1, passive: true, id: "p" },
      { autoApply: true, essenceRequired: 1, passive: false, id: "a" },
      { autoApply: true, essenceRequired: 9, passive: true, id: "no" },
    ];
    const c = { system: { upgradeTiers: [{ id: "ignored" }], toObject: () => ({ upgradeTiers: tiers }) } };
    const r = _qualifyingTiers(actor(), c);
    expect(r.passive.map(t => t.id)).toEqual(["p"]);
    expect(r.active.map(t => t.id)).toEqual(["a"]);
  });
  it("falls back to system.upgradeTiers when toObject is absent", () => {
    const c = charm({ upgradeTiers: [{ autoApply: true, essenceRequired: 1, passive: true, id: "x" }] });
    expect(_qualifyingTiers(actor(), c).passive).toHaveLength(1);
  });
});

describe("mergeEffects", () => {
  const base = () => ({
    attackBonus: { enabled: false, accuracyDice: "1", accuracySuccesses: "0", damageDice: "2", postSoakDamageDice: "0", soakPiercing: 1, damageDicePerMote: false, postSoakDicePerMote: false, ignoreAccuracyPenalties: false, ignoreRangeBand: false, ignoresArmor: false },
    dvBonus: { enabled: false, dodgeBonus: 1, parryBonus: 0, ignoreAllPenalties: false, ignorePenaltyTypes: ["a"] },
    soakBonus: { enabled: false, bashing: 1, lethal: 0, aggravated: 0, hardnessAdd: 0, hardnessSetTo: 2 },
    statBoost: { enabled: false, changes: [1] },
    healthGrant: { enabled: false, options: ["x"] },
    rateBonus: { enabled: false, formula: "2" },
    speedModifier: { enabled: false, delta: -1, minimum: 4 },
    moteRecovery: { enabled: false, event: "e0", action: "a0", formula: "f0", source: "s0" },
    targetPenalty: { enabled: false, amount: -1, amountFormula: "", scope: "all" },
  });

  it("does not mutate the base and returns a clone with no tiers", () => {
    const b = base();
    const m = mergeEffects(b, [], null);
    expect(m).toEqual(b);
    expect(m).not.toBe(b);
  });

  it("merges attackBonus numerically, evaluating formulas with rollData", () => {
    const t = { attackBonus: { enabled: true, accuracyDice: "@ess", accuracySuccesses: "1", damageDice: "3", postSoakDamageDice: "2", soakPiercing: 2, damageDicePerMote: true, ignoresArmor: true } };
    const m = mergeEffects(base(), [t], null, { ess: 3 });
    expect(m.attackBonus).toMatchObject({ enabled: true, accuracyDice: "4", accuracySuccesses: "1", damageDice: "5", postSoakDamageDice: "2", soakPiercing: 3, damageDicePerMote: true, ignoresArmor: true });
  });

  it("merges dvBonus", () => {
    const t = { dvBonus: { enabled: true, dodgeBonus: 2, parryBonus: 1, dodgeBonusFormula: "@ess", parryBonusFormula: "1", ignoreAllPenalties: true, ignorePenaltyTypes: ["b"] } };
    const m = mergeEffects(base(), [t], null);
    expect(m.dvBonus).toMatchObject({ dodgeBonus: 3, parryBonus: 1, dodgeBonusFormula: "@ess", parryBonusFormula: "1", ignoreAllPenalties: true, ignorePenaltyTypes: ["a", "b"] });
  });

  it("merges soakBonus; hardnessSetTo takes max and formulas replace", () => {
    const t = { soakBonus: { enabled: true, bashing: 1, lethal: 2, aggravated: 3, hardnessAdd: 1, hardnessSetTo: 5, bashingFormula: "b", lethalFormula: "l", aggravatedFormula: "ag" } };
    const m = mergeEffects(base(), [t], null);
    expect(m.soakBonus).toMatchObject({ bashing: 2, lethal: 2, aggravated: 3, hardnessAdd: 1, hardnessSetTo: 5, bashingFormula: "b", lethalFormula: "l", aggravatedFormula: "ag" });
    expect(mergeEffects(base(), [{ soakBonus: { enabled: true, hardnessSetTo: 1 } }], null).soakBonus.hardnessSetTo).toBe(2);
    expect(mergeEffects(base(), [{ soakBonus: { enabled: true, hardnessSetTo: 0 } }], null).soakBonus.hardnessSetTo).toBe(2);
  });

  it("concatenates statBoost changes and healthGrant options", () => {
    const m = mergeEffects(base(), [{ statBoost: { enabled: true, changes: [2] }, healthGrant: { enabled: true, options: ["y"] } }], null);
    expect(m.statBoost.changes).toEqual([1, 2]);
    expect(m.healthGrant.options).toEqual(["x", "y"]);
  });

  it("rateBonus sums evaluated formulas", () => {
    const m = mergeEffects(base(), [{ rateBonus: { enabled: true, formula: "@x" } }], null, { x: 5 });
    expect(m.rateBonus.formula).toBe("7");
  });

  it("speedModifier sums delta, max minimum, deltaFormula replaces", () => {
    const m = mergeEffects(base(), [{ speedModifier: { enabled: true, delta: -2, minimum: 5, deltaFormula: "d" } }], null);
    expect(m.speedModifier).toMatchObject({ delta: -3, minimum: 5, deltaFormula: "d" });
    const m2 = mergeEffects(base(), [{ speedModifier: { enabled: true } }], null);
    expect(m2.speedModifier).toMatchObject({ delta: -1, minimum: 4 });
  });

  it("moteRecovery is last-writer-wins on provided fields only", () => {
    const m = mergeEffects(base(), [{ moteRecovery: { enabled: true, event: "e1", formula: "f1" } }], null);
    expect(m.moteRecovery).toMatchObject({ event: "e1", action: "a0", formula: "f1", source: "s0" });
    const m2 = mergeEffects(base(), [{ moteRecovery: { enabled: true, action: "a2", source: "s2" } }], null);
    expect(m2.moteRecovery).toMatchObject({ event: "e0", action: "a2", source: "s2" });
  });

  it("targetPenalty keeps the harsher (lower) amount, formula, and non-all scope", () => {
    const m = mergeEffects(base(), [{ targetPenalty: { enabled: true, amount: -3, amountFormula: "af", scope: "melee" } }], null);
    expect(m.targetPenalty).toMatchObject({ amount: -3, amountFormula: "af", scope: "melee" });
    const m2 = mergeEffects(base(), [{ targetPenalty: { enabled: true, amount: 0, scope: "all" } }], null);
    expect(m2.targetPenalty).toMatchObject({ amount: -1, scope: "all" });
  });

  it("disabled tier sections are ignored", () => {
    const m = mergeEffects(base(), [{ rateBonus: { enabled: false, formula: "9" } }], null);
    expect(m.rateBonus.formula).toBe("2");
    expect(m.rateBonus.enabled).toBe(false);
  });

  it("active tier merges after passive and zeroes modeExclusive sections first", () => {
    const b = base();
    b.rateBonus = { enabled: true, modeExclusive: true, formula: "5", note: "n", flag: true, list: [1], num: 7 };
    const m = mergeEffects(b, [{ rateBonus: { enabled: true, formula: "2" } }], { rateBonus: { enabled: true, formula: "1" } });
    expect(m.rateBonus.formula).toBe("3");
    expect(m.rateBonus).toMatchObject({ note: "", flag: false, list: [], num: 0, modeExclusive: true, enabled: true });
  });

  it("modeExclusive sections stay intact when no active tier is selected", () => {
    const b = base();
    b.rateBonus = { enabled: true, modeExclusive: true, formula: "5" };
    expect(mergeEffects(b, [], null).rateBonus.formula).toBe("5");
  });

  it("modeExclusive reset leaves section disabled when active tier lacks it", () => {
    const b = base();
    b.rateBonus = { enabled: true, modeExclusive: true, formula: "5" };
    const m = mergeEffects(b, [], { attackBonus: { enabled: false } });
    expect(m.rateBonus).toMatchObject({ enabled: false, formula: "" });
  });
});
