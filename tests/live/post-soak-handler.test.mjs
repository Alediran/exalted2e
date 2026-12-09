// tests/live/post-soak-handler.test.mjs
// The defender-side handler of the mote spend step. Foundry-only modules are mocked.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const offerFor = vi.fn();
const askAndSpend = vi.fn();
vi.mock("../../module/combat/attack-steps.mjs", () => ({
  runDefenseStep: vi.fn(), rollDamageStep: vi.fn(), applyDamageStep: vi.fn(),
  tryFireAttackSuccess: vi.fn(), applyOnHitSoakReduction: vi.fn(),
  postSoakOfferFor: (...a) => offerFor(...a), askAndSpendPostSoakMotes: (...a) => askAndSpend(...a),
}));
vi.mock("../../module/combat/knockback.mjs", () => ({ computeKnockbackResolution: vi.fn(), resolveKnockdownResist: vi.fn() }));
vi.mock("../../module/live/gate.mjs", () => ({ showDice: vi.fn(async () => {}) }));

const { postSoakHandler } = await import("../../module/live/attack-step-handlers.mjs");

const attack = { actorId: "a1", targetId: "t1" };
const inputs = { damagePool: 4 };
const ev = { payload: { stepInput: { attack, targetId: "t1", inputs } } };
const defender = { id: "t1", name: "Bob" };
const offer = { rate: 2, damage: 6, periAvail: 3, persAvail: 4, available: 7, maxSpend: 6 };

beforeEach(() => {
  offerFor.mockReset(); askAndSpend.mockReset();
  globalThis.game = { actors: { get: id => (id === "t1" ? defender : undefined) } };
});
afterEach(() => { delete globalThis.game; });

describe("postSoakHandler", () => {
  it("pass spends nothing", async () => {
    expect(await postSoakHandler({ event: ev, choice: "pass" })).toEqual({ spent: 0 });
    expect(askAndSpend).not.toHaveBeenCalled();
  });
  it("spend opens the dialog on the defender and returns the amount", async () => {
    offerFor.mockReturnValue(offer);
    askAndSpend.mockResolvedValue(3);
    expect(await postSoakHandler({ event: ev, choice: "spend" })).toEqual({ spent: 3 });
    expect(offerFor).toHaveBeenCalledWith({ attack, targetActor: defender, inputs });
    expect(askAndSpend).toHaveBeenCalledWith(defender, offer);
  });
  it("returns zero when the offer is gone or the defender is missing", async () => {
    offerFor.mockReturnValue(null);
    expect(await postSoakHandler({ event: ev, choice: "spend" })).toEqual({ spent: 0 });
    const gone = { payload: { stepInput: { attack, targetId: "nobody", inputs } } };
    expect(await postSoakHandler({ event: gone, choice: "spend" })).toEqual({ spent: 0 });
    expect(askAndSpend).not.toHaveBeenCalled();
  });
});
