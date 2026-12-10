// tests/live/limit-handlers.test.mjs
// The limit break and villainy step handlers run on the answering client. The shared steps are mocked.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const performLimitBreak = vi.fn();
const performVillainyRoll = vi.fn();
vi.mock("../../module/combat/limit-break-steps.mjs", () => ({ performLimitBreak: (...a) => performLimitBreak(...a) }));
vi.mock("../../module/combat/villainy-steps.mjs", () => ({ performVillainyRoll: (...a) => performVillainyRoll(...a) }));

const { limitBreakHandler, villainyHandler } = await import("../../module/live/limit-step-handlers.mjs");
const { wireLiveLimit } = await import("../../module/live/limit-wire.mjs");

const warn = vi.fn();
const actor = { id: "a1", name: "Ana", isOwner: true };
const makeWorld = (a = actor) => {
  globalThis.game = { actors: { get: id => (id === "a1" ? a : null) }, i18n: { localize: k => k }, scenes: { contents: [] } };
  globalThis.ui = { notifications: { warn } };
};
beforeEach(() => { performLimitBreak.mockReset(); performVillainyRoll.mockReset(); warn.mockClear(); makeWorld(); });
afterEach(() => { delete globalThis.game; delete globalThis.ui; });

const lbEv = { payload: { stepInput: { actorId: "a1", virtueFlawId: "v1", virtueRating: 3 } } };
const avEv = { payload: { stepInput: { actorId: "a1", actorName: "Ana", pool: 5, stunt: 1 } } };

describe("limitBreakHandler", () => {
  it("runs the shared step for the chosen option and returns done", async () => {
    performLimitBreak.mockResolvedValue({ choice: "full", willpowerGained: 3, virtueRating: 3 });
    const out = await limitBreakHandler({ event: lbEv, choice: "full" });
    expect(performLimitBreak).toHaveBeenCalledWith({ actor, choice: "full", virtueFlawId: "v1", virtueRating: 3 });
    expect(out).toEqual({ done: true, choice: "full", willpowerGained: 3 });
  });
  it("ignores an unknown choice", async () => {
    expect(await limitBreakHandler({ event: lbEv, choice: "nope" })).toEqual({ skipped: true });
    expect(performLimitBreak).not.toHaveBeenCalled();
  });
  it("reports a missing actor and a foreign actor (with a warning)", async () => {
    globalThis.game.actors.get = () => null;
    expect(await limitBreakHandler({ event: lbEv, choice: "partial" })).toEqual({ missing: true });
    makeWorld({ ...actor, isOwner: false });
    expect(await limitBreakHandler({ event: lbEv, choice: "partial" })).toEqual({ missing: true });
    expect(warn).toHaveBeenCalledWith("EX2E.NotOwner");
    expect(performLimitBreak).not.toHaveBeenCalled();
  });
});

describe("villainyHandler", () => {
  it("Skip rolls nothing", async () => {
    expect(await villainyHandler({ event: avEv, choice: "skip" })).toEqual({ skipped: true });
    expect(performVillainyRoll).not.toHaveBeenCalled();
  });
  it("Roll runs the shared step and returns its outcome as done", async () => {
    performVillainyRoll.mockResolvedValue({ successes: 2, limitBefore: 6, limitAfter: 4 });
    const out = await villainyHandler({ event: avEv, choice: "roll" });
    expect(performVillainyRoll).toHaveBeenCalledWith({ actor, pool: 5, stunt: 1, actorName: "Ana" });
    expect(out).toEqual({ done: true, successes: 2, limitBefore: 6, limitAfter: 4 });
  });
  it("reports a missing or foreign actor", async () => {
    makeWorld({ ...actor, isOwner: false });
    expect(await villainyHandler({ event: avEv, choice: "roll" })).toEqual({ missing: true });
    expect(performVillainyRoll).not.toHaveBeenCalled();
  });
});

describe("wireLiveLimit", () => {
  it("registers both steps", () => {
    const registerStep = vi.fn();
    globalThis.game.exalted2e = { live: { registerStep } };
    wireLiveLimit();
    expect(registerStep).toHaveBeenCalledWith("limit.break", limitBreakHandler);
    expect(registerStep).toHaveBeenCalledWith("limit.villainy", villainyHandler);
  });
  it("does nothing without a facade", () => {
    globalThis.game.exalted2e = undefined;
    expect(() => wireLiveLimit()).not.toThrow();
  });
});
