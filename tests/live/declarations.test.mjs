// tests/live/declarations.test.mjs
// Ephemeral output of declaration, summon and lifecycle cards (Phase 10, Batch B).
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  declarationFields, presentCard,
  actionDeclaredSpec, shapeshiftSpec, coordinationSpec, demonSummonSpec, ghostSummonSpec,
  titledLinesSpec, stuntRewardSpec, massGuardSpec, oathSanctifiedSpec, resonanceEruptionSpec,
  resplendencyActivationSpec, resplendentParadoxSpec,
} from "../../module/live/declarations.mjs";

const t = (k, d) => (d ? `${k}|${JSON.stringify(d)}` : k);
const AUD = ["gm", "p1"];

describe("declarationFields", () => {
  it("is a system-family event with the given type, title, lines and icon", () => {
    const f = declarationFields({ type: "declaration.action", title: "T", lines: ["a", "", null, "b"], icon: "fa-x" }, { audience: AUD });
    expect(f).toMatchObject({ family: "system", type: "declaration.action", audience: AUD });
    expect(f.display).toEqual({ title: "T", lines: ["a", "b"], icon: "fa-x" });
  });
  it("keeps state and extra payload", () => {
    const f = declarationFields({ type: "x", title: "T", state: "success", payload: { n: 2 } }, { audience: AUD });
    expect(f.payload).toEqual({ state: "success", n: 2 });
  });
});

describe("spec composers", () => {
  it("action declared: label, speed, and DV penalty only when set", () => {
    const s = actionDeclaredSpec({ actorName: "Ann", label: "Dash", speed: 3, dvPenalty: 0 }, t);
    expect(s.type).toBe("declaration.action");
    expect(s.title).toBe("Dash");
    expect(s.lines).toContain("EX2E.Speed: 3");
    expect(s.lines.join()).not.toContain("EX2E.DvPenalty");
    const s2 = actionDeclaredSpec({ actorName: "Ann", label: "Dash", speed: 3, dvPenalty: 2 }, t);
    expect(s2.lines).toContain("EX2E.DvPenalty: −2");
  });
  it("shapeshift: DBT line vs target form line, cost with m", () => {
    const a = shapeshiftSpec({ actorName: "Ann", isDBT: true, cost: 5 }, t);
    expect(a.type).toBe("declaration.shapeshift");
    expect(a.lines[0]).toBe("Ann EX2E.ShapeshiftCardDBT");
    expect(a.lines).toContain("EX2E.Cost: 5m");
    const b = shapeshiftSpec({ actorName: "Ann", isDBT: false, toLabel: "To", targetName: "Wolf", cost: 7 }, t);
    expect(b.lines[0]).toBe("To: Wolf");
  });
  it("coordination: success shows target, successes and DV reduction; failure shows the fail label", () => {
    const ok = coordinationSpec({ coordinatorName: "Ann", targetName: "Bob", pool: 8, successes: 4, difficulty: 3, dvReduction: 2, tick: 9, success: true, failLabel: "Failed" }, t);
    expect(ok.state).toBe("success");
    expect(ok.lines).toContain("EX2E.Target: Bob");
    expect(ok.lines.join()).toContain("EX2E.CoordinationDVReduction");
    const bad = coordinationSpec({ coordinatorName: "Ann", targetName: "Bob", pool: 8, successes: 1, difficulty: 3, dvReduction: 0, tick: 9, success: false, failLabel: "Failed" }, t);
    expect(bad.state).toBe("failure");
    expect(bad.lines).toContain("Failed");
    expect(bad.lines.join()).not.toContain("EX2E.Target");
  });
  it("demon summon: state follows the outcome", () => {
    const base = { actorName: "Ann", spellName: "", demonName: "D", circleLabel: "Third", pool: 9, successes: 5, difficulty: 4, outcomeText: "ok" };
    expect(demonSummonSpec({ ...base, bound: true }, t).state).toBe("success");
    expect(demonSummonSpec({ ...base, botched: true }, t).state).toBe("botch");
    expect(demonSummonSpec({ ...base }, t).state).toBe("failure");
    expect(demonSummonSpec(base, t).title).toBe("EX2E.DemonSummonSetupTitle");
    expect(demonSummonSpec({ ...base, spellName: "Sp" }, t).title).toBe("Sp");
    expect(demonSummonSpec(base, t).type).toBe("declaration.demonSummon");
  });
  it("ghost summon: caster outcome is a success", () => {
    const base = { actorName: "Ann", spellName: "Sp", ghostName: "G", outcomeText: "x", totalRounds: 3 };
    const w = ghostSummonSpec({ ...base, outcome: "caster" }, t);
    expect(w.state).toBe("success");
    expect(w.type).toBe("declaration.ghostSummon");
    expect(ghostSummonSpec({ ...base, outcome: "ghost" }, t).state).toBe("failure");
  });
  it("titled-lines card (manse, affliction): subtitle, lines and warning", () => {
    const s = titledLinesSpec("declaration.manse", { title: "Cap", subtitle: "M · Ann", lines: ["l1"], warning: "bad", icon: "i" });
    expect(s).toMatchObject({ type: "declaration.manse", title: "Cap", state: "warning", icon: "i" });
    expect(s.lines).toEqual(["M · Ann", "l1", "bad"]);
    expect(titledLinesSpec("declaration.manse", { title: "C", lines: [] }).state).toBeNull();
  });
  it("stunt reward: one line per reward plus waste lines", () => {
    const s = stuntRewardSpec({ actorName: "Ann", rewards: [{ stunt: 2, motes: 2, willpower: 1 }], wastedMotes: 1, wastedWillpower: 0 }, t);
    expect(s.type).toBe("declaration.stuntReward");
    expect(s.lines).toContain(`EX2E.StuntRewardLine|${JSON.stringify({ stunt: 2, motes: 2, wp: 1 })}`);
    expect(s.lines.some(l => l.startsWith("EX2E.StuntRewardMotes"))).toBe(true);
    expect(s.lines.some(l => l.startsWith("EX2E.StuntRewardWillpower"))).toBe(false);
  });
  it("mass guard: lists the names", () => {
    const s = massGuardSpec({ names: ["A", "B"] }, t);
    expect(s.lines).toEqual(["A, B"]);
    expect(s.type).toBe("declaration.massGuard");
  });
  it("oath: body line and optional description", () => {
    expect(oathSanctifiedSpec({ actorName: "A", targetNames: "B", description: "" }, t).lines.filter(Boolean)).toHaveLength(1);
    expect(oathSanctifiedSpec({ actorName: "A", targetNames: "B", description: "Never lie" }, t).lines).toContain("Never lie");
  });
  it("resonance eruption: essence level line", () => {
    const s = resonanceEruptionSpec({ actorName: "A", essenceLevel: 3 }, t);
    expect(s.lines).toContain("EX2E.EruptionEssenceLevel: 3");
    expect(s.type).toBe("declaration.resonanceEruption");
  });
  it("resplendency activation: college, keyword, endurance, paradox only when gained", () => {
    const s = resplendencyActivationSpec({ actorName: "A", name: "Res", college: "Fire", keyword: "K", enduranceSpent: 2, enduranceLeft: 5, paradoxGained: 0 }, t);
    expect(s.title).toBe("Res");
    expect(s.lines).toContain("Fire · K");
    expect(s.lines).toContain("EX2E.ResplendencyEnduranceSpent: 2");
    expect(s.lines.join()).not.toContain("EX2E.ResplendencyParadoxGained");
    expect(resplendencyActivationSpec({ actorName: "A", name: "Res", enduranceSpent: 2, enduranceLeft: 5, paradoxGained: 1 }, t).lines.join()).toContain("EX2E.ResplendencyParadoxGained: 1");
  });
  it("resplendent paradox: trigger labels, totals, and pattern bite banner state", () => {
    const s = resplendentParadoxSpec({ actorName: "A", identity: "Id", triggerLabels: ["k1"], dice: 3, gained: 2, total: 10, patternBite: true }, t);
    expect(s.state).toBe("warning");
    expect(s.lines).toContain("k1");
    expect(s.lines).toContain("EX2E.Paradox: 10/10");
    expect(s.lines).toContain("EX2E.PatternBite");
    expect(resplendentParadoxSpec({ actorName: "A", triggerLabels: [], dice: 3, gained: 0, total: 2, patternBite: false }, t).state).toBeNull();
  });
});

describe("presentCard", () => {
  const emit = vi.fn(async () => {});
  const legacy = vi.fn(async () => ({ id: "m1" }));
  const setup = enabled => {
    globalThis.game = {
      i18n: { localize: k => k, format: (k, d) => `${k}|${JSON.stringify(d)}` },
      user: { id: "p1" },
      exalted2e: { live: { isEnabled: () => enabled, emit, audienceAll: () => ["gm", "p1", "p2"] } },
    };
  };
  beforeEach(() => { emit.mockClear(); legacy.mockClear(); });
  afterEach(() => { delete globalThis.game; });

  it("setting off: runs legacy, emits nothing, returns its value", async () => {
    setup(false);
    const out = await presentCard(() => massGuardSpec({ names: ["A"] }, t), legacy);
    expect(out).toEqual({ id: "m1" });
    expect(emit).not.toHaveBeenCalled();
  });
  it("setting on: emits to everyone and skips legacy", async () => {
    setup(true);
    const out = await presentCard(() => massGuardSpec({ names: ["A"] }, t), legacy);
    expect(out).toBeNull();
    expect(legacy).not.toHaveBeenCalled();
    const f = emit.mock.calls[0][0];
    expect(f.type).toBe("declaration.massGuard");
    expect([...f.audience].sort()).toEqual(["gm", "p1", "p2"]);
  });
  it("setting on but emit fails: falls back to legacy", async () => {
    setup(true);
    emit.mockRejectedValueOnce(new Error("boom"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const out = await presentCard(() => massGuardSpec({ names: ["A"] }, t), legacy);
    spy.mockRestore();
    expect(out).toEqual({ id: "m1" });
  });
});
