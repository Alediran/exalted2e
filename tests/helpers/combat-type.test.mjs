import { describe, it, expect } from "vitest";
import { COMBAT_TYPES, normalizeCombatType, joinRollLabelKey, canAddCombatant } from "../../module/helpers/combat-type.mjs";

describe("combat type helpers", () => {
  it("normalizes unknown values to physical", () => {
    expect(normalizeCombatType(undefined)).toBe("physical");
    expect(normalizeCombatType("bogus")).toBe("physical");
    for (const t of COMBAT_TYPES) expect(normalizeCombatType(t)).toBe(t);
  });
  it("social combat uses Join Debate", () => {
    expect(joinRollLabelKey("social")).toBe("EX2E.JoinDebate");
    expect(joinRollLabelKey("physical")).toBe("EX2E.JoinBattle");
    expect(joinRollLabelKey(undefined)).toBe("EX2E.JoinBattle");
  });
  it("units only join mass combats", () => {
    expect(canAddCombatant("mass", "unit")).toBe(true);
    expect(canAddCombatant("physical", "unit")).toBe(false);
    expect(canAddCombatant(undefined, "unit")).toBe(false);
    expect(canAddCombatant("social", "unit")).toBe(false);
    expect(canAddCombatant("physical", "character")).toBe(true);
  });
});

import { actionListFor, actionConfigFor, wheelTitleKey, SOCIAL_ACTIONS } from "../../module/helpers/combat-type.mjs";

describe("combat type actions", () => {
  const base = {
    guard: { speed: 3, dvMod: 0 }, move: { speed: 0, dvMod: 0 }, dash: { speed: 3, dvMod: 2 },
    aim: { speed: 3, dvMod: 1 }, simpleCharm: { speed: 6, dvMod: 1 }, clinchHold: { clinchOnly: true, speed: 3, dvMod: 0 },
  };
  it("social uses the social action list with the social Speed and DV", () => {
    const list = actionListFor("social", base);
    expect(list.map(([k]) => k)).toEqual(["move", "dash", "guard", "inactive", "monologue", "miscellaneous"]);
    expect(Object.fromEntries(list).dash).toMatchObject({ speed: 3, dvMod: 3 });
    expect(Object.fromEntries(list).monologue).toMatchObject({ speed: 3, dvMod: 2 });
    expect(Object.fromEntries(list).miscellaneous).toMatchObject({ speed: 5, dvMod: 2 });
  });
  it("physical keeps every non-clinch action", () => {
    expect(actionListFor("physical", base).map(([k]) => k)).toEqual(["guard", "move", "dash", "aim", "simpleCharm"]);
  });
  it("mass hides Aim", () => {
    expect(actionListFor("mass", base).map(([k]) => k)).not.toContain("aim");
    expect(actionConfigFor("mass", "aim", base)).toBeNull();
  });
  it("social attack config and wheel titles exist", () => {
    expect(SOCIAL_ACTIONS.socialAttack.attackOnly).toBe(true);
    expect(wheelTitleKey("social")).toBe("EX2E.TickWheelTitleSocial");
    expect(wheelTitleKey(undefined)).toBe("EX2E.TickWheelTitle");
  });
});
