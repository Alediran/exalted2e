// tests/live/third-excellency-handlers.test.mjs
// The Foundry-only modules are mocked; the handlers run against a stubbed game.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const fire = vi.fn();
const showDice = vi.fn(async () => {});
vi.mock("../../module/combat/attack-steps.mjs", () => ({
  runDefenseStep: vi.fn(), rollDamageStep: vi.fn(), applyDamageStep: vi.fn(),
  tryFireAttackSuccess: (...a) => fire(...a), applyOnHitSoakReduction: vi.fn(),
}));
vi.mock("../../module/combat/knockback.mjs", () => ({ computeKnockbackResolution: vi.fn(), resolveKnockdownResist: vi.fn() }));
vi.mock("../../module/live/gate.mjs", () => ({ showDice: (...a) => showDice(...a) }));

const { thirdAttackerHandler, thirdDefenderHandler } = await import("../../module/live/attack-step-handlers.mjs");

const makeActor = (activate, system = {}) => {
  const charm = { type: "charm", system: { excellency: "third", ability: "dodge" }, activateCharm: vi.fn(async () => activate) };
  return { charm, actor: { system, items: { find: fn => [charm].find(fn) } } };
};
const ev = attack => ({ payload: { stepInput: { attack, targetId: "t1" } } });

beforeEach(() => {
  fire.mockClear(); showDice.mockClear();
  globalThis.Roll = class {
    async evaluate() { this.terms = [{ results: [{ result: 9 }] }]; return this; }
  };
});
afterEach(() => { delete globalThis.game; delete globalThis.Roll; });

describe("thirdAttackerHandler", () => {
  const attack = { actorId: "a1", attackerExcKey: "dodge", dice: [{ face: 3 }, { face: 8 }], successes: 1 };

  it("pass sets step4Passed without spending the charm", async () => {
    const { charm, actor } = makeActor(true);
    globalThis.game = { actors: { get: () => actor } };
    const out = await thirdAttackerHandler({ event: ev(attack), choice: "pass" });
    expect(out.step4Passed).toBe(true);
    expect(charm.activateCharm).not.toHaveBeenCalled();
    expect(fire).not.toHaveBeenCalled();   // no defense yet
  });
  it("reroll pays the charm, rerolls, shows the dice and returns the new attack", async () => {
    const { charm, actor } = makeActor(true);
    globalThis.game = { actors: { get: id => (id === "a1" ? actor : null) } };
    const out = await thirdAttackerHandler({ event: ev(attack), choice: "reroll" });
    expect(charm.activateCharm).toHaveBeenCalledOnce();
    expect(out.thirdExcUsedByAttacker).toBe(true);
    expect(out.dice.map(d => d.face)).toEqual([9, 8]);
    expect(out.successes).toBe(2);
    expect(showDice).toHaveBeenCalledWith(expect.anything(), null);
    expect(fire).not.toHaveBeenCalled();   // no defense yet
  });
  it("fires the success hook only when a defense already exists", async () => {
    const { actor } = makeActor(true);
    globalThis.game = { actors: { get: () => actor } };
    await thirdAttackerHandler({ event: ev({ ...attack, defense: { type: "dodge", dv: 1 } }), choice: "pass" });
    expect(fire).toHaveBeenCalledOnce();
  });
  it("returns the attack unchanged when the charm cannot be paid for", async () => {
    const { actor } = makeActor(false);
    globalThis.game = { actors: { get: () => actor } };
    const out = await thirdAttackerHandler({ event: ev(attack), choice: "reroll" });
    expect(out).toBe(attack);
    expect(showDice).not.toHaveBeenCalled();
    expect(fire).not.toHaveBeenCalled();
  });
  it("returns the attack unchanged when the charm is missing", async () => {
    globalThis.game = { actors: { get: () => ({ items: { find: () => undefined } }) } };
    expect(await thirdAttackerHandler({ event: ev(attack), choice: "reroll" })).toBe(attack);
  });
});

describe("thirdDefenderHandler", () => {
  const attack = { targetId: "t1", defenderExcKey: "dodge", defense: { type: "dodge", dv: 3 } };

  it("pass sets step5Passed", async () => {
    const { actor } = makeActor(true);
    globalThis.game = { actors: { get: () => actor } };
    const out = await thirdDefenderHandler({ event: ev(attack), choice: "pass" });
    expect(out.step5Passed).toBe(true);
    expect(fire).toHaveBeenCalledOnce();
  });
  it("bump pays the charm and adds floor(ability / 2) to the DV", async () => {
    const { charm, actor } = makeActor(true, { abilities: { dodge: { value: 5 } }, attributes: {} });
    globalThis.game = { actors: { get: id => (id === "t1" ? actor : null) } };
    const out = await thirdDefenderHandler({ event: ev(attack), choice: "bump" });
    expect(charm.activateCharm).toHaveBeenCalledOnce();
    expect(out.defense.dv).toBe(5);
    expect(out.thirdExcUsedByDefender).toBe(true);
  });
  it("returns the attack unchanged when the charm cannot be paid for", async () => {
    const { actor } = makeActor(false, { abilities: { dodge: { value: 5 } } });
    globalThis.game = { actors: { get: () => actor } };
    expect(await thirdDefenderHandler({ event: ev(attack), choice: "bump" })).toBe(attack);
  });
});
