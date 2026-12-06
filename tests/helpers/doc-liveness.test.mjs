// tests/helpers/doc-liveness.test.mjs
import { describe, it, expect } from "vitest";
import { isActorLive, isCombatantLive } from "../../module/helpers/doc-liveness.mjs";

const set = (...ids) => ({ has: id => ids.includes(id) });

describe("isCombatantLive", () => {
  it("is true while the combat and the combatant both exist", () => {
    const combatant = { id: "c1", parent: { id: "k1" }, collection: set("c1") };
    expect(isCombatantLive(combatant, set("k1"))).toBe(true);
  });
  it("is false when the combat was deleted (deleteCombat hook)", () => {
    const combatant = { id: "c1", parent: { id: "k1" }, collection: set("c1") };
    expect(isCombatantLive(combatant, set())).toBe(false);
  });
  it("is false when the combatant left its combat (deleteCombatant hook)", () => {
    const combatant = { id: "c1", parent: { id: "k1" }, collection: set() };
    expect(isCombatantLive(combatant, set("k1"))).toBe(false);
  });
  it("is false for no combatant or a combatant with no parent", () => {
    expect(isCombatantLive(null, set("k1"))).toBe(false);
    expect(isCombatantLive({ id: "c1" }, set("k1"))).toBe(false);
  });
});

describe("isActorLive", () => {
  it("follows game.actors for a world actor", () => {
    expect(isActorLive({ id: "a" }, set("a"))).toBe(true);
    expect(isActorLive({ id: "a" }, set())).toBe(false);
  });
});
