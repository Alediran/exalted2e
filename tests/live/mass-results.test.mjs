// tests/live/mass-results.test.mjs
// Ephemeral output of unit action and mass combat action cards (Phase 10, Batch C).
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { unitActionSpec, massActionSpec, presentUnitAction, presentMassAction, massExhaustionUnits } from "../../module/live/mass-results.mjs";

const t = (k, d) => (d ? `${k}|${JSON.stringify(d)}` : k);
const roll = { attackerName: "Legion", pool: 6, successes: 4, difficulty: 3, success: true };

describe("unitActionSpec", () => {
  it("disband has no roll and is a botch-state card", () => {
    const s = unitActionSpec({ actionKey: "disband", attackerName: "Legion" }, t);
    expect(s.type).toBe("declaration.unitAction");
    expect(s.title).toBe("Legion");
    expect(s.state).toBe("botch");
    expect(s.lines).toContain("EX2E.UnitDisbandedBanner");
  });
  it("signal shows the signal text and no roll line", () => {
    const s = unitActionSpec({ actionKey: "signal", attackerName: "Legion", signalText: "3 relays" }, t);
    expect(s.title).toBe("EX2E.ActionSignal");
    expect(s.lines).toEqual(["Legion", "3 relays"]);
  });
  it("charge success shows the roll, the banner and the endurance change only when it cost something", () => {
    const s = unitActionSpec({ ...roll, actionKey: "charge", enduranceCost: 1, enduranceBefore: 3, enduranceAfter: 2 }, t);
    expect(s.title).toBe("EX2E.ActionCharge");
    expect(s.state).toBe("success");
    expect(s.lines).toContain("EX2E.Pool: 6 · EX2E.Successes: 4 · EX2E.Difficulty: 3");
    expect(s.lines).toContain("EX2E.ChargeSuccess");
    expect(s.lines).toContain("EX2E.Endurance: 3 → 2");
    const free = unitActionSpec({ ...roll, actionKey: "charge", enduranceCost: 0, enduranceBefore: 3, enduranceAfter: 3 }, t);
    expect(free.lines.join()).not.toContain("EX2E.Endurance");
  });
  it("charge failure uses the failure banner and state", () => {
    const s = unitActionSpec({ ...roll, success: false, actionKey: "charge" }, t);
    expect(s.state).toBe("failure");
    expect(s.lines).toContain("EX2E.ChargeFail");
  });
  it("change formation names the new formation by its label key", () => {
    const s = unitActionSpec({ ...roll, actionKey: "change-formation", newFormation: "close" }, t);
    expect(s.lines).toContain("EX2E.Formation: EX2E.FormationClose");
  });
  it("disengage success names the target", () => {
    const s = unitActionSpec({ ...roll, actionKey: "disengage", defenderName: "Foe" }, t);
    expect(s.lines).toContain("EX2E.Target: Foe");
  });
  it("split success lists both magnitudes; failure warns the unit hesitates", () => {
    const ok = unitActionSpec({ ...roll, actionKey: "split", parentMagAfter: 3, newUnitName: "Half", newUnitMag: 2 }, t);
    expect(ok.lines).toContain("Legion: EX2E.Magnitude 3");
    expect(ok.lines).toContain("Half: EX2E.NewUnitMagnitude 2");
    const bad = unitActionSpec({ ...roll, success: false, actionKey: "split" }, t);
    expect(bad.state).toBe("warning");
    expect(bad.lines).toContain("EX2E.SplitHesitates");
    expect(bad.lines).toContain("EX2E.UnitHesitates");
  });
  it("merge shows the target roll when present and the resulting magnitude on success", () => {
    const s = unitActionSpec({ ...roll, actionKey: "merge", defenderName: "Foe", targetPool: 5, targetSuccesses: 3, targetDiceDetails: [{}], resultMagnitude: 7 }, t);
    expect(s.lines).toContain("Foe EX2E.Pool: 5 · EX2E.Successes: 3");
    expect(s.lines).toContain("EX2E.ResultingMagnitude: 7");
    const bad = unitActionSpec({ ...roll, success: false, actionKey: "merge" }, t);
    expect(bad.state).toBe("warning");
  });
  it("rally shows the change that matches the sub effect and the hesitation note", () => {
    const org = unitActionSpec({ ...roll, actionKey: "rally", subEffect: "organisation", relaysBefore: 1, relaysAfter: 2, hesitationCleared: true }, t);
    expect(org.lines).toContain("EX2E.Relays: 1 → 2");
    expect(org.lines).toContain("EX2E.RallyHesitationCleared");
    const num = unitActionSpec({ ...roll, actionKey: "rally", subEffect: "numbers", magnitudeBefore: 3, magnitudeAfter: 4 }, t);
    expect(num.lines).toContain("EX2E.Magnitude: 3 → 4");
    const sw = unitActionSpec({ ...roll, actionKey: "rally", subEffect: "second-wind", enduranceBefore: 1, enduranceAfter: 3 }, t);
    expect(sw.lines).toContain("EX2E.Endurance: 1 → 3");
  });
  it("exhaustion failure shows the endurance loss and a fatigue warning", () => {
    const s = unitActionSpec({ ...roll, success: false, actionKey: "exhaustion", enduranceBefore: 1, enduranceAfter: 0, nowFatigued: true }, t);
    expect(s.state).toBe("warning");
    expect(s.lines).toContain("EX2E.ExhaustionFatigued");
    expect(s.lines).toContain("EX2E.Endurance: 1 → 0");
    const ok = unitActionSpec({ ...roll, actionKey: "exhaustion", enduranceBefore: 2 }, t);
    expect(ok.lines).toContain("EX2E.Endurance: 2");
  });
  it("turn has just the roll and the banner", () => {
    const s = unitActionSpec({ ...roll, actionKey: "turn" }, t);
    expect(s.lines).toContain("EX2E.TurnSuccess");
    expect(s.title).toBe("EX2E.ActionTurn");
  });
});

describe("massActionSpec", () => {
  it("with a roll: outcome, summary and formation arrow", () => {
    const s = massActionSpec({ unitName: "Legion", actionLabel: "Rally", success: true, outcome: "Rallied", summary: "3 vs 2", formationLabel: "Close" });
    expect(s).toMatchObject({ type: "declaration.massAction", title: "Rally", state: "success" });
    expect(s.lines).toEqual(["Legion", "Rallied", "3 vs 2 → Close"]);
  });
  it("without a roll there is no state", () => {
    const s = massActionSpec({ unitName: "Legion", actionLabel: "Signal" });
    expect(s.state).toBeNull();
  });
  it("failure state", () => {
    expect(massActionSpec({ unitName: "L", actionLabel: "A", outcome: "No" }).state).toBe("failure");
  });
});

describe("presenters", () => {
  let emit;
  const setup = enabled => {
    emit = vi.fn().mockResolvedValue(undefined);
    globalThis.game = {
      user: { id: "me" },
      i18n: { localize: k => k, format: k => k },
      exalted2e: { live: { isEnabled: () => enabled, emit, audienceAll: () => ["gm", "p1"] } },
    };
  };
  beforeEach(() => setup(true));
  afterEach(() => { delete globalThis.game; });

  it("on: emits one system event to everyone, skips the legacy card, returns null", async () => {
    const legacy = vi.fn();
    const res = await presentUnitAction({ ...roll, actionKey: "turn" }, legacy);
    expect(res).toBeNull();
    expect(legacy).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledTimes(1);
    const f = emit.mock.calls[0][0];
    expect(f).toMatchObject({ family: "system", type: "declaration.unitAction" });
    expect(f.audience).toEqual(expect.arrayContaining(["gm", "p1", "me"]));
  });
  it("off: runs the legacy card and returns its value", async () => {
    setup(false);
    const legacy = vi.fn().mockResolvedValue("msg");
    expect(await presentUnitAction({ ...roll, actionKey: "turn" }, legacy)).toBe("msg");
    expect(emit).not.toHaveBeenCalled();
  });
  it("emit failure falls back to the chat card", async () => {
    emit.mockRejectedValue(new Error("x"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const legacy = vi.fn().mockResolvedValue("msg");
    expect(await presentMassAction({ unitName: "L", actionLabel: "A" }, legacy)).toBe("msg");
    spy.mockRestore();
  });
  it("mass action on: emits declaration.massAction", async () => {
    await presentMassAction({ unitName: "L", actionLabel: "A" }, vi.fn());
    expect(emit.mock.calls[0][0].type).toBe("declaration.massAction");
  });
});

describe("massExhaustionUnits", () => {
  const atk = { id: "a", name: "Legion" }, def = { id: "d", name: "Rebels" };
  const resolve = id => ({ a: atk, tokA: atk, d: def }[id] ?? null);
  const unitVsUnit = { attackerIsUnit: true, attackerActorId: "tokA", attackerCharged: true, defenderIsUnit: true, defenderActorId: "d" };

  it("unit vs unit: one entry per unit, only the attacker carries charged", () => {
    expect(massExhaustionUnits(unitVsUnit, atk, def, resolve)).toEqual([
      { actor: atk, actorId: "tokA", charged: true },
      { actor: def, actorId: "d", charged: false },
    ]);
  });
  it("hero attacks unit: only the defending unit", () => {
    const st = { attackerIsUnit: false, attackerCharged: false, defenderIsUnit: true, defenderActorId: "d" };
    expect(massExhaustionUnits(st, { id: "h" }, def, resolve)).toEqual([{ actor: def, actorId: "d", charged: false }]);
  });
  it("unit attacks hero: only the attacking unit", () => {
    const st = { attackerIsUnit: true, attackerActorId: "a", attackerCharged: false, defenderIsUnit: false, defenderActorId: "h" };
    expect(massExhaustionUnits(st, atk, { id: "h" }, resolve)).toEqual([{ actor: atk, actorId: "a", charged: false }]);
  });
  it("a unit that no longer exists (disbanded) gets no prompt", () => {
    const gone = id => (id === "d" ? null : resolve(id));
    expect(massExhaustionUnits(unitVsUnit, atk, def, gone).map(u => u.actorId)).toEqual(["tokA"]);
  });
});
