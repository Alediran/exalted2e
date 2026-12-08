// tests/live/attack-support.test.mjs
import { describe, it, expect, afterEach } from "vitest";
import { ephemeralAttackSupport, isAttackEphemeralReady, setAttackEphemeralReady, hasDefenseThirdExcellency } from "../../module/live/attack-support.mjs";

const okCtx = { hasTarget: true, isClinch: false, targetHasThirdExc: false, targetHasCounterattack: false, defenderResponders: 2 };
const okAttack = {};

describe("ephemeralAttackSupport", () => {
  afterEach(() => setAttackEphemeralReady(true));

  it("is on by default and off when the kill switch is off", () => {
    expect(isAttackEphemeralReady()).toBe(true);
    setAttackEphemeralReady(false);
    expect(isAttackEphemeralReady()).toBe(false);
    expect(ephemeralAttackSupport(okAttack, okCtx)).toEqual({ supported: false, reasons: ["not-ready"] });
  });
  it("supports a plain attack once the switch is on", () => {
    setAttackEphemeralReady(true);
    expect(ephemeralAttackSupport(okAttack, okCtx)).toEqual({ supported: true, reasons: [] });
  });
  it("lists every reason that forces the chat card", () => {
    setAttackEphemeralReady(true);
    const out = ephemeralAttackSupport(
      { isCounterattack: true, isHomingReattack: true, homingAttack: true, attackerHasThirdExc: true },
      { hasTarget: false, isClinch: true, targetHasThirdExc: true, targetHasCounterattack: true, defenderResponders: 0 });
    expect(out.supported).toBe(false);
    expect(out.reasons.sort()).toEqual([
      "attacker-third-excellency", "clinch", "counterattack", "defender-counterattack",
      "defender-third-excellency", "homing", "homing-reattack", "no-responder", "no-target",
    ]);
  });
  it("needs at least one active user who can answer for the defender", () => {
    setAttackEphemeralReady(true);
    expect(ephemeralAttackSupport(okAttack, { ...okCtx, defenderResponders: 0 }).reasons).toEqual(["no-responder"]);
  });
});

describe("hasDefenseThirdExcellency", () => {
  const exc = ability => ({ system: { excellency: "third", ability } });
  it("ignores a Third Excellency keyed to an ability that is not a defense", () => {
    expect(hasDefenseThirdExcellency([exc("craft"), exc("presence")])).toBe(false);
  });
  it("counts dodge, melee, martialArts and dexterity", () => {
    for (const k of ["dodge", "melee", "martialArts", "dexterity"]) expect(hasDefenseThirdExcellency([exc(k)])).toBe(true);
  });
  it("ignores non-third excellencies and empty input", () => {
    expect(hasDefenseThirdExcellency([{ system: { excellency: "first", ability: "dodge" } }])).toBe(false);
    expect(hasDefenseThirdExcellency(undefined)).toBe(false);
  });
});
