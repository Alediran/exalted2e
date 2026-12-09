// tests/live/counterattack-handler.test.mjs
// The Foundry-only modules are mocked; the handler runs against a stubbed game.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const rollAttack = vi.fn(async () => ({ ephemeral: true }));
const prompt = vi.fn();
vi.mock("../../module/combat/attack-steps.mjs", () => ({
  runDefenseStep: vi.fn(), rollDamageStep: vi.fn(), applyDamageStep: vi.fn(),
  tryFireAttackSuccess: vi.fn(), applyOnHitSoakReduction: vi.fn(),
}));
vi.mock("../../module/combat/knockback.mjs", () => ({ computeKnockbackResolution: vi.fn(), resolveKnockdownResist: vi.fn() }));
vi.mock("../../module/live/gate.mjs", () => ({ showDice: vi.fn(async () => {}) }));
vi.mock("../../module/dialogs/counterattack-dialog.mjs", () => ({ CounterattackDialog: { prompt: (...a) => prompt(...a) } }));
vi.mock("../../module/rolls/exalted-roll.mjs", () => ({ ExaltedRoll: { rollAttack: (...a) => rollAttack(...a) } }));

const { counterattackHandler } = await import("../../module/live/attack-step-handlers.mjs");

const attack = { actorId: "a1", targetId: "t1", defense: { type: "dodge", dv: 2 } };
const ev = { payload: { stepInput: { attack, targetId: "t1" } } };

const makeWorld = ({ activate = true, unblockable = false } = {}) => {
  const charm = {
    id: "c1", name: "Reflex", type: "charm",
    system: { keywords: ["Counterattack"], counterattackUnblockableVariant: unblockable },
    activateCharm: vi.fn(async () => activate),
  };
  const weapon = { id: "w1", name: "Sword", type: "weapon", system: { equipped: true, modes: [{ name: "Slash" }, { name: "Stab" }] } };
  const other = { id: "c2", type: "charm", system: { keywords: [] } };
  const items = [charm, weapon, other];
  items.get = id => items.find(i => i.id === id);
  const defender = { id: "t1", items };
  const attacker = { id: "a1", name: "Ana" };
  globalThis.game = { actors: { get: id => ({ t1: defender, a1: attacker })[id] } };
  return { charm, defender, attacker };
};

beforeEach(() => { rollAttack.mockClear(); prompt.mockReset(); });
afterEach(() => { delete globalThis.game; });

describe("counterattackHandler", () => {
  it("pass sets step9Passed and touches nothing else", async () => {
    const { charm } = makeWorld();
    const out = await counterattackHandler({ event: ev, choice: "pass" });
    expect(out).toEqual({ ...attack, step9Passed: true });
    expect(prompt).not.toHaveBeenCalled();
    expect(charm.activateCharm).not.toHaveBeenCalled();
  });

  it("counter pays the charm without a flow, fires the attack back and marks the attack", async () => {
    const { charm, defender, attacker } = makeWorld();
    prompt.mockResolvedValue({ charmId: "c1", weaponId: "w1", modeIndex: 1 });
    const out = await counterattackHandler({ event: { ...ev, flowId: "f1", ownerId: "u1" }, choice: "counter" });
    expect(prompt).toHaveBeenCalledOnce();
    const arg = prompt.mock.calls[0][0];
    expect(arg.charms).toEqual([charm]);
    expect(arg.targetName).toBe("Ana");
    expect(arg.weaponModes.map(m => [m.weaponId, m.modeIndex])).toEqual([["w1", 0], ["w1", 1]]);
    expect(arg.weaponModes[0].label).toContain("Slash");
    expect(charm.activateCharm).toHaveBeenCalledWith();   // no flow argument: undo does not rewind the flow
    expect(rollAttack).toHaveBeenCalledWith(defender, "w1", {
      modeIndex: 1, isCounterattack: true, originalAttackMessageId: null,
      explicitTargetActor: attacker, extraKeywords: [],
    });
    expect(out).toEqual({ ...attack, counterattackTriggered: true, counterattackCharm: "Reflex" });
  });

  it("adds Unblockable for the unblockable variant", async () => {
    makeWorld({ unblockable: true });
    prompt.mockResolvedValue({ charmId: "c1", weaponId: "w1", modeIndex: 0 });
    await counterattackHandler({ event: ev, choice: "counter" });
    expect(rollAttack.mock.calls[0][2].extraKeywords).toEqual(["Unblockable"]);
  });

  it("returns the attack unchanged when the dialog is cancelled", async () => {
    const { charm } = makeWorld();
    prompt.mockResolvedValue(null);
    expect(await counterattackHandler({ event: ev, choice: "counter" })).toBe(attack);
    expect(charm.activateCharm).not.toHaveBeenCalled();
    expect(rollAttack).not.toHaveBeenCalled();
  });

  it("returns the attack unchanged when the charm cannot be paid for", async () => {
    makeWorld({ activate: false });
    prompt.mockResolvedValue({ charmId: "c1", weaponId: "w1", modeIndex: 0 });
    expect(await counterattackHandler({ event: ev, choice: "counter" })).toBe(attack);
    expect(rollAttack).not.toHaveBeenCalled();
  });

  it("returns the attack unchanged when an actor is missing", async () => {
    globalThis.game = { actors: { get: () => null } };
    expect(await counterattackHandler({ event: ev, choice: "counter" })).toBe(attack);
  });
});
