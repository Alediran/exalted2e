// tests/live/button-card-handlers.test.mjs
// The button card step handlers run on the answering client. The shared steps are mocked.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const applyFlux = vi.fn();
const convertTokens = vi.fn();
const fireAttack = vi.fn();
const postNotice = vi.fn();
vi.mock("../../module/hooks/actor-lifecycle.mjs", () => ({ _applyFluxDamage: (...a) => applyFlux(...a) }));
vi.mock("../../module/combat/gremlin-syndrome.mjs", () => ({ convertGremlinTokens: (...a) => convertTokens(...a) }));
vi.mock("../../module/combat/flurry-steps.mjs", () => ({ fireFlurryAttack: (...a) => fireAttack(...a) }));
vi.mock("../../module/helpers/notice-cards.mjs", () => ({ postNotice: (...a) => postNotice(...a) }));

const { fluxHandler, gremlinHandler, flurryHandler } = await import("../../module/live/button-card-handlers.mjs");
const { wireLiveButtonCards } = await import("../../module/live/button-card-wire.mjs");

const warn = vi.fn();
const actor = { id: "a1", name: "Ana", isOwner: true };
const makeWorld = ({ a = actor, isGM = true, flurry = { dicePenalty: 1 } } = {}) => {
  globalThis.game = {
    user: { isGM }, actors: { get: id => (id === "a1" ? a : null) }, i18n: { localize: k => k }, scenes: { contents: [] },
    combat: { combatants: [{ actorId: "a1", flags: { exalted2e: flurry ? { flurry } : {} } }] },
  };
  globalThis.ui = { notifications: { warn } };
};
beforeEach(() => { [applyFlux, convertTokens, fireAttack, postNotice, warn].forEach(f => f.mockReset()); makeWorld(); });
afterEach(() => { delete globalThis.game; delete globalThis.ui; });

const ev = stepInput => ({ payload: { stepInput } });

describe("fluxHandler", () => {
  it("runs the shared flux step and returns the count", async () => {
    applyFlux.mockResolvedValue(2);
    expect(await fluxHandler({ event: ev({ actorId: "a1", tier: "burning" }), choice: "apply" })).toEqual({ done: true, count: 2 });
    expect(applyFlux).toHaveBeenCalledWith(actor, "burning");
  });
  it("Skip does nothing", async () => {
    expect(await fluxHandler({ event: ev({ actorId: "a1", tier: "burning" }), choice: "skip" })).toEqual({ skipped: true });
    expect(applyFlux).not.toHaveBeenCalled();
  });
  it("nothing to aim at (null) is reported as missing so the card can be posted", async () => {
    applyFlux.mockResolvedValue(null);
    expect(await fluxHandler({ event: ev({ actorId: "a1", tier: "burning" }), choice: "apply" })).toEqual({ missing: true });
  });
  it("a missing actor or a non-GM answering is missing", async () => {
    expect(await fluxHandler({ event: ev({ actorId: "zz", tier: "burning" }), choice: "apply" })).toEqual({ missing: true });
    makeWorld({ isGM: false });
    expect(await fluxHandler({ event: ev({ actorId: "a1", tier: "burning" }), choice: "apply" })).toEqual({ missing: true });
    expect(applyFlux).not.toHaveBeenCalled();
  });
});

describe("gremlinHandler", () => {
  it("converts the tokens and posts the gremlinConverted notice", async () => {
    convertTokens.mockResolvedValue(2);
    expect(await gremlinHandler({ event: ev({ actorId: "a1" }), choice: "convert" })).toEqual({ done: true, tokens: 2 });
    expect(convertTokens).toHaveBeenCalledWith(actor);
    expect(postNotice).toHaveBeenCalledWith("gremlinConverted", { name: "Ana" }, { actor });
  });
  it("Skip converts nothing", async () => {
    expect(await gremlinHandler({ event: ev({ actorId: "a1" }), choice: "skip" })).toEqual({ skipped: true });
    expect(convertTokens).not.toHaveBeenCalled();
  });
  it("a missing actor or a non-GM answering is missing", async () => {
    expect(await gremlinHandler({ event: ev({ actorId: "zz" }), choice: "convert" })).toEqual({ missing: true });
    makeWorld({ isGM: false });
    expect(await gremlinHandler({ event: ev({ actorId: "a1" }), choice: "convert" })).toEqual({ missing: true });
    expect(convertTokens).not.toHaveBeenCalled();
  });
});

describe("flurryHandler", () => {
  const input = { actorId: "a1", attacks: [{ index: 0, weaponId: "w1", modeIndex: 0 }, { index: 2, weaponId: "w2", modeIndex: 1 }] };
  it("fires the chosen attack through the shared step and reports it fired", async () => {
    fireAttack.mockResolvedValue({ ephemeral: true });
    expect(await flurryHandler({ event: ev(input), choice: "2" })).toEqual({ done: true, index: 2, fired: true });
    expect(fireAttack).toHaveBeenCalledWith(actor, "w2", 1);
  });
  it("reports fired false when the attack was not made", async () => {
    fireAttack.mockResolvedValue(null);
    expect(await flurryHandler({ event: ev(input), choice: "0" })).toEqual({ done: true, index: 0, fired: false });
  });
  it("Done and an unknown choice fire nothing", async () => {
    expect(await flurryHandler({ event: ev(input), choice: "done" })).toEqual({ skipped: true });
    expect(await flurryHandler({ event: ev(input), choice: "7" })).toEqual({ skipped: true });
    expect(fireAttack).not.toHaveBeenCalled();
  });
  it("reports expired when the flurry flag is gone (the turn moved on)", async () => {
    makeWorld({ flurry: null });
    expect(await flurryHandler({ event: ev(input), choice: "0" })).toEqual({ expired: true });
    expect(fireAttack).not.toHaveBeenCalled();
  });
  it("reports a missing or foreign actor, with a warning for a foreign one", async () => {
    globalThis.game.actors.get = () => null;
    expect(await flurryHandler({ event: ev(input), choice: "0" })).toEqual({ missing: true });
    makeWorld({ a: { ...actor, isOwner: false } });
    expect(await flurryHandler({ event: ev(input), choice: "0" })).toEqual({ missing: true });
    expect(warn).toHaveBeenCalledWith("EX2E.NotOwner");
    expect(fireAttack).not.toHaveBeenCalled();
  });
});

describe("wireLiveButtonCards", () => {
  it("registers the three steps", () => {
    const registerStep = vi.fn();
    globalThis.game.exalted2e = { live: { registerStep } };
    wireLiveButtonCards();
    expect(registerStep).toHaveBeenCalledWith("btn.flux", fluxHandler);
    expect(registerStep).toHaveBeenCalledWith("btn.gremlin", gremlinHandler);
    expect(registerStep).toHaveBeenCalledWith("btn.flurry", flurryHandler);
  });
  it("does nothing without a facade", () => {
    globalThis.game.exalted2e = undefined;
    expect(() => wireLiveButtonCards()).not.toThrow();
  });
});
