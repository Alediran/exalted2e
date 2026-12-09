// tests/live/attack-support.test.mjs
import { describe, it, expect, afterEach } from "vitest";
import { ephemeralAttackSupport, isAttackEphemeralReady, setAttackEphemeralReady } from "../../module/live/attack-support.mjs";

const okCtx = { hasTarget: true, defenderResponders: 2 };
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
    const out = ephemeralAttackSupport({}, { hasTarget: false, defenderResponders: 0 });
    expect(out.supported).toBe(false);
    expect(out.reasons.sort()).toEqual(["no-responder", "no-target"]);
  });
  it("no longer sends clinch, counterattack or Counterattack-defender attacks to the card", () => {
    setAttackEphemeralReady(true);
    expect(ephemeralAttackSupport({ isCounterattack: true }, { ...okCtx, isClinch: true, targetHasCounterattack: true }))
      .toEqual({ supported: true, reasons: [] });
  });
  it("no longer sends homing attacks or homing re-attacks to the card", () => {
    setAttackEphemeralReady(true);
    expect(ephemeralAttackSupport({ homingAttack: true, isHomingReattack: true }, okCtx)).toEqual({ supported: true, reasons: [] });
  });
  it("needs at least one active user who can answer for the defender", () => {
    setAttackEphemeralReady(true);
    expect(ephemeralAttackSupport(okAttack, { ...okCtx, defenderResponders: 0 }).reasons).toEqual(["no-responder"]);
  });
});
