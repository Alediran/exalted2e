// tests/live/resist-handlers.test.mjs
// The resist step handlers run on the answering client. The shared steps are mocked.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const performStatusResist = vi.fn();
const performHazardResist = vi.fn();
vi.mock("../../module/combat/resist-steps.mjs", () => ({
  performStatusResist: (...a) => performStatusResist(...a),
  performHazardResist: (...a) => performHazardResist(...a),
}));

const { statusResistHandler, hazardResistHandler } = await import("../../module/live/resist-step-handlers.mjs");
const { wireLiveResist } = await import("../../module/live/resist-wire.mjs");

const warn = vi.fn();
const target = { id: "t1", name: "Bob", isOwner: true };
const makeWorld = (actor = target) => {
  globalThis.game = { actors: { get: id => (id === "t1" ? actor : null) }, i18n: { localize: k => k }, scenes: { contents: [] } };
  globalThis.ui = { notifications: { warn } };
};
beforeEach(() => { performStatusResist.mockReset(); performHazardResist.mockReset(); warn.mockClear(); makeWorld(); });
afterEach(() => { delete globalThis.game; delete globalThis.ui; });

const statusEv = { payload: { stepInput: { targetActorId: "t1", status: "Poison", onFail: "applyCrippling", resistPool: "@sta", resistDice: 3 } } };
const hazardEv = { payload: { stepInput: { actorId: "t1", hazardName: "Lava", damagePool: "5", traumaType: "lethal", difficulty: 3 } } };

describe("statusResistHandler", () => {
  it("Skip does nothing and reports skipped", async () => {
    expect(await statusResistHandler({ event: statusEv, choice: "skip" })).toEqual({ skipped: true });
    expect(performStatusResist).not.toHaveBeenCalled();
  });

  it("Roll runs the shared step on the target with the stored dice and returns its outcome as done", async () => {
    performStatusResist.mockResolvedValue({ pool: 3, successes: 1, autoFail: false, resisted: true, applyStatus: false });
    const out = await statusResistHandler({ event: statusEv, choice: "roll" });
    expect(performStatusResist).toHaveBeenCalledWith({
      target, status: "Poison", onFail: "applyCrippling", resistPool: "@sta", storedDice: 3,
    });
    expect(out).toEqual({ done: true, pool: 3, successes: 1, autoFail: false, resisted: true, applyStatus: false });
  });

  it("reports a missing actor", async () => {
    globalThis.game.actors.get = () => null;
    expect(await statusResistHandler({ event: statusEv, choice: "roll" })).toEqual({ missing: true });
    expect(performStatusResist).not.toHaveBeenCalled();
  });

  it("refuses an actor this user does not own, with a warning", async () => {
    makeWorld({ ...target, isOwner: false });
    expect(await statusResistHandler({ event: statusEv, choice: "roll" })).toEqual({ missing: true });
    expect(warn).toHaveBeenCalledWith("EX2E.NotOwner");
    expect(performStatusResist).not.toHaveBeenCalled();
  });
});

describe("hazardResistHandler", () => {
  it("Skip does nothing and reports skipped", async () => {
    expect(await hazardResistHandler({ event: hazardEv, choice: "skip" })).toEqual({ skipped: true });
    expect(performHazardResist).not.toHaveBeenCalled();
  });

  it("Roll runs the shared step and returns done with its outcome", async () => {
    performHazardResist.mockResolvedValue({ resisted: false, successes: 1, hits: 2 });
    const out = await hazardResistHandler({ event: hazardEv, choice: "roll" });
    expect(performHazardResist).toHaveBeenCalledWith({
      actor: target, damagePool: "5", traumaType: "lethal", difficulty: 3, hazardName: "Lava",
    });
    expect(out).toEqual({ done: true, resisted: false, successes: 1, hits: 2 });
  });

  it("returns null (the flow asks again) when the roll dialog was closed", async () => {
    performHazardResist.mockResolvedValue(null);
    expect(await hazardResistHandler({ event: hazardEv, choice: "roll" })).toBeNull();
  });

  it("reports a missing actor and a foreign actor", async () => {
    globalThis.game.actors.get = () => null;
    expect(await hazardResistHandler({ event: hazardEv, choice: "roll" })).toEqual({ missing: true });
    makeWorld({ ...target, isOwner: false });
    expect(await hazardResistHandler({ event: hazardEv, choice: "roll" })).toEqual({ missing: true });
    expect(performHazardResist).not.toHaveBeenCalled();
  });

  it("finds an unlinked token actor by its token id", async () => {
    const tokenActor = { id: "w1", name: "Tok", isOwner: true };
    globalThis.game = {
      actors: { get: () => null }, i18n: { localize: k => k },
      scenes: { contents: [{ tokens: { get: id => (id === "tok1" ? { actor: tokenActor } : null) } }] },
    };
    performHazardResist.mockResolvedValue({ resisted: true, successes: 3, hits: 0 });
    await hazardResistHandler({ event: { payload: { stepInput: { ...hazardEv.payload.stepInput, actorId: "tok1" } } }, choice: "roll" });
    expect(performHazardResist.mock.calls[0][0].actor).toBe(tokenActor);
  });
});

describe("wireLiveResist", () => {
  it("registers both steps on the facade", () => {
    const registerStep = vi.fn();
    globalThis.game.exalted2e = { live: { registerStep } };
    wireLiveResist();
    expect(registerStep).toHaveBeenCalledWith("resist.status", statusResistHandler);
    expect(registerStep).toHaveBeenCalledWith("resist.hazard", hazardResistHandler);
  });
  it("does nothing without a facade", () => {
    globalThis.game.exalted2e = undefined;
    expect(() => wireLiveResist()).not.toThrow();
  });
});
