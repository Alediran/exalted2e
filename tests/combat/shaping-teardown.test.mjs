// tests/combat/shaping-teardown.test.mjs
import { describe, it, expect } from "vitest";
import { shapingTeardownPlan, isActorLive } from "../../module/combat/shaping-teardown.mjs";

describe("shapingTeardownPlan", () => {
  it("does everything for a normal interrupt", () => {
    expect(shapingTeardownPlan()).toEqual({
      refund: true, tearDownAe: true, clearCombatantFlags: true, resetInitiative: true,
    });
  });
  it("skips every combatant write when the combat was deleted, but still refunds the actor", () => {
    expect(shapingTeardownPlan({ combatDeleted: true })).toEqual({
      refund: true, tearDownAe: true, clearCombatantFlags: false, resetInitiative: false,
    });
  });
  it("skips refund and effect removal when the actor is gone", () => {
    expect(shapingTeardownPlan({ actorLive: false })).toEqual({
      refund: false, tearDownAe: false, clearCombatantFlags: true, resetInitiative: true,
    });
  });
  it("skips everything when both are gone", () => {
    expect(shapingTeardownPlan({ combatDeleted: true, actorLive: false })).toEqual({
      refund: false, tearDownAe: false, clearCombatantFlags: false, resetInitiative: false,
    });
  });
});

describe("isActorLive", () => {
  const world = ids => ({ has: id => ids.includes(id) });
  it("is true for a world actor that is still in game.actors", () => {
    expect(isActorLive({ id: "a" }, world(["a"]))).toBe(true);
  });
  it("is false for a world actor that left game.actors", () => {
    expect(isActorLive({ id: "a" }, world(["b"]))).toBe(false);
  });
  it("is false for no actor", () => {
    expect(isActorLive(null, world(["a"]))).toBe(false);
  });
  it("follows the token for an unlinked token actor", () => {
    const token = { id: "t", collection: world(["t"]) };
    expect(isActorLive({ id: "a", isToken: true, parent: token }, world([]))).toBe(true);
    const gone = { id: "t", collection: world([]) };
    expect(isActorLive({ id: "a", isToken: true, parent: gone }, world(["a"]))).toBe(false);
  });
});
