// tests/combat/third-excellency.test.mjs
import { describe, it, expect, afterEach, vi } from "vitest";
import {
  findThirdExcCharm, recomputeDiceStats, rerollAttackFailures, bumpDefenderDV,
} from "../../module/combat/third-excellency.mjs";

const stubRoll = faces => {
  globalThis.Roll = class {
    constructor(formula) { this.formula = formula; globalThis.__rollFormula = formula; }
    async evaluate() { this.terms = [{ results: faces.map(result => ({ result })) }]; return this; }
  };
};

afterEach(() => { delete globalThis.Roll; delete globalThis.__rollFormula; vi.restoreAllMocks(); });

describe("findThirdExcCharm", () => {
  const charm = (excellency, ability) => ({ type: "charm", system: { excellency, ability } });
  const actor = items => ({ items: { find: fn => items.find(fn) } });
  it("finds the third excellency for the ability", () => {
    const hit = charm("third", "dodge");
    expect(findThirdExcCharm(actor([charm("first", "dodge"), charm("third", "melee"), hit]), "dodge")).toBe(hit);
  });
  it("returns undefined when none matches or no actor", () => {
    expect(findThirdExcCharm(actor([charm("third", "melee")]), "dodge")).toBeUndefined();
    expect(findThirdExcCharm(null, "dodge")).toBeUndefined();
  });
});

describe("recomputeDiceStats", () => {
  it("tallies in place and flags a botch", () => {
    const dice = [{ face: 1 }, { face: 3 }];
    const out = recomputeDiceStats(dice);
    expect(out.dice).toBe(dice);
    expect(out).toMatchObject({ successes: 0, botch: true });
    expect(dice[0].cls).toBe("one");
  });
  it("counts 10 as two successes", () => {
    expect(recomputeDiceStats([{ face: 10 }, { face: 8 }])).toMatchObject({ successes: 3, botch: false });
  });
});

describe("rerollAttackFailures", () => {
  it("returns a null roll and unchanged successes when nothing failed", async () => {
    stubRoll([]);
    const attack = { dice: [{ face: 10 }, { face: 7 }], successes: 3, botch: false };
    const { newAttack, roll } = await rerollAttackFailures(attack);
    expect(roll).toBeNull();
    expect(newAttack.successes).toBe(3);
    expect(newAttack.thirdExcUsedByAttacker).toBe(true);
    expect(globalThis.__rollFormula).toBeUndefined();
  });
  it("rerolls only the failed dice", async () => {
    stubRoll([9, 2]);
    const attack = { dice: [{ face: 3 }, { face: 8 }, { face: 5 }], successes: 1, botch: false };
    const { newAttack, roll } = await rerollAttackFailures(attack);
    expect(globalThis.__rollFormula).toBe("2d10");
    expect(roll).not.toBeNull();
    expect(newAttack.dice.map(d => d.face)).toEqual([9, 8, 2]);
    expect(newAttack.successes).toBe(2);
    expect(newAttack.botch).toBe(false);
    expect(attack.dice.map(d => d.face)).toEqual([3, 8, 5]);
  });
});

describe("bumpDefenderDV", () => {
  const attack = { defenderExcKey: "dodge", defense: { type: "dodge", dv: 5 } };
  it("adds floor(ability / 2) for an ability key", () => {
    const out = bumpDefenderDV(attack, { system: { abilities: { dodge: { value: 5 } }, attributes: {} } });
    expect(out.defense).toEqual({ type: "dodge", dv: 7 });
    expect(out.thirdExcUsedByDefender).toBe(true);
  });
  it("adds floor(value / 2) for an attribute key", () => {
    const out = bumpDefenderDV({ ...attack, defenderExcKey: "dexterity" }, { system: { attributes: { dexterity: { value: 3 } }, abilities: {} } });
    expect(out.defense.dv).toBe(6);
  });
  it("gives a bump of 0 for a missing ability", () => {
    const out = bumpDefenderDV(attack, { system: { attributes: {}, abilities: {} } });
    expect(out.defense.dv).toBe(5);
    expect(out.thirdExcUsedByDefender).toBe(true);
  });
  it("does not change the input attack", () => {
    bumpDefenderDV(attack, { system: { abilities: { dodge: { value: 4 } } } });
    expect(attack.defense.dv).toBe(5);
  });
});
