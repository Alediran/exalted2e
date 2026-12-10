// tests/combat/limit-steps.test.mjs
// The shared work of the Limit Break buttons and the Act of Villainy roll.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const { performLimitBreak } = await import("../../module/combat/limit-break-steps.mjs");
const { applyVillainySuccesses } = await import("../../module/combat/villainy-steps.mjs");

const makeActor = ({ limit = 10, wp = 2, wpMax = 6, flaw = { id: "v1", system: { baseVirtue: "valor" }, name: "Bloodlust" }, effects = [] } = {}) => ({
  system: { limit, willpower: { value: wp, max: wpMax } },
  items: { get: id => (flaw && id === flaw.id ? flaw : null) },
  effects,
  update: vi.fn(async () => {}),
  createEmbeddedDocuments: vi.fn(async () => {}),
});
beforeEach(() => {
  globalThis.game = { i18n: { localize: k => k, format: (k, d) => `${k}|${JSON.stringify(d)}` } };
});
afterEach(() => { delete globalThis.game; });

describe("performLimitBreak", () => {
  it("full: resets Limit, regains willpower up to the max, stamps the effect once", async () => {
    const actor = makeActor({ wp: 5, wpMax: 6 });
    const out = await performLimitBreak({ actor, choice: "full", virtueFlawId: "v1", virtueRating: 3 });
    expect(actor.update).toHaveBeenCalledWith({ "system.limit": 0, "system.willpower.value": 6 });
    expect(out.willpowerGained).toBe(1);
    expect(out.choice).toBe("full");
    expect(actor.createEmbeddedDocuments).toHaveBeenCalledOnce();
    expect(actor.createEmbeddedDocuments.mock.calls[0][0]).toBe("ActiveEffect");
    expect(actor.createEmbeddedDocuments.mock.calls[0][1]).toHaveLength(1);
  });

  it("partial: resets Limit only, still stamps the effect", async () => {
    const actor = makeActor();
    const out = await performLimitBreak({ actor, choice: "partial", virtueFlawId: "v1", virtueRating: 3 });
    expect(actor.update).toHaveBeenCalledWith({ "system.limit": 0 });
    expect(out.willpowerGained).toBe(0);
    expect(actor.createEmbeddedDocuments).toHaveBeenCalledOnce();
  });

  it("full with a rating of 0 regains nothing", async () => {
    const actor = makeActor();
    await performLimitBreak({ actor, choice: "full", virtueFlawId: "v1", virtueRating: 0 });
    expect(actor.update).toHaveBeenCalledWith({ "system.limit": 0 });
  });

  it("does not stamp a second effect when one already exists", async () => {
    const actor = makeActor({ effects: [{ flags: { exalted2e: { limitBreakEffect: {} } } }] });
    await performLimitBreak({ actor, choice: "partial", virtueFlawId: "v1", virtueRating: 2 });
    expect(actor.createEmbeddedDocuments).not.toHaveBeenCalled();
  });

  it("stamps nothing without a virtue flaw", async () => {
    const actor = makeActor({ flaw: null });
    await performLimitBreak({ actor, choice: "partial", virtueFlawId: null, virtueRating: 0 });
    expect(actor.createEmbeddedDocuments).not.toHaveBeenCalled();
  });
});

describe("applyVillainySuccesses", () => {
  it("lowers Limit by the successes, never below 0", async () => {
    const actor = makeActor({ limit: 8 });
    expect(await applyVillainySuccesses(actor, 3)).toEqual({ limitBefore: 8, limitAfter: 5 });
    expect(actor.update).toHaveBeenCalledWith({ "system.limit": 5 });
    const low = makeActor({ limit: 2 });
    expect(await applyVillainySuccesses(low, 6)).toEqual({ limitBefore: 2, limitAfter: 0 });
  });
});
