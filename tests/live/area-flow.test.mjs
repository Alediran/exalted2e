// tests/live/area-flow.test.mjs
// runAreaFlow against a scripted fake of the live facade.
import { describe, it, expect } from "vitest";
import { runAreaFlow, AREA_RETRY_CAP } from "../../module/live/area-flow.mjs";

const t = (key, data) => (data ? `${key}|${JSON.stringify(data)}` : key);
const ans = choice => ({ choice, answeredBy: "gm", cancelled: false });
const types = e => e.map(x => x.type);
const attackOf = (extra = {}) => ({
  actorId: "a1", actorName: "Ana", weaponName: "Fire Burst", rawDamage: 6, damageType: "lethal",
  isAreaAttack: true, regionId: "r1", areaShape: "circle",
  areaTargets: [{ id: "t1", name: "Bob" }, { id: "t2", name: "Cy" }],
  areaResist: { pool: "stamina+resistance", difficulty: 2, effect: "avoid" },
  ...extra,
});

/**
 * script: { answers: { "<flowId>|<step>": value or [values] }, results: { same keys } }.
 * `ask` for the resist step waits until `gateAt` asks arrived, so a sequential flow would hang.
 */
function makeDeps({ answers = {}, results = {}, targets = ["t1", "t2"], gms = ["gm"], gateAt = 0 } = {}) {
  const emitted = [], asked = [], ended = [], created = [], awaited = [];
  const take = (map, key, fallback) => {
    const v = map[key];
    if (Array.isArray(v)) return v.length > 1 ? v.shift() : v[0];
    return v === undefined ? fallback : v;
  };
  let release; const gate = new Promise(r => { release = r; });
  const live = {
    flows: {
      create(o) { created.push(o.id ?? "flow1"); return { id: o.id ?? "flow1", ...o }; },
      end(id) { ended.push(id); },
    },
    emit: async f => { emitted.push(f); },
    ask: async f => {
      asked.push(f);
      if (f.prompt.step === "area.resist" && gateAt && asked.filter(a => a.prompt.step === "area.resist").length >= gateAt) release();
      if (f.prompt.step === "area.resist" && gateAt) await gate;
      return take(answers, `${f.flowId}|${f.prompt.step}`, ans(f.prompt.choices[0].id));
    },
    awaitResult: async (flowId, step) => { awaited.push(`${flowId}|${step}`); return take(results, `${flowId}|${step}`, { value: { done: true } }); },
    clearClaim: () => {},
  };
  const targetAud = Object.fromEntries(targets.map(id => [id, [`owner-${id}`, "gm"]]));
  const deps = {
    live, t, selfId: "u1",
    audiences: { all: ["owner-t1", "owner-t2", "gm", "u1"], gms, targets: targetAud },
    typeLabel: id => `label:${id}`,
  };
  return { deps, emitted, asked, ended, created, awaited };
}

const resistKey = id => `flow1:${id}|area.resist`;
const applyKey = id => `flow1:${id}|area.apply`;
const done = (successes, passed) => ({ value: { done: true, successes, passed } });
const applied = id => ({ value: { done: true, targetId: id, targetName: id === "t1" ? "Bob" : "Cy", before: { h: id } } });

describe("runAreaFlow resist phase", () => {
  it("asks every target at the same time, each on its own sub-flow with its own audience", async () => {
    const h = makeDeps({
      gateAt: 2,
      results: { [resistKey("t1")]: done(3, true), [resistKey("t2")]: done(0, false), [applyKey("t2")]: applied("t2") },
    });
    await runAreaFlow(h.deps, { attack: attackOf() });
    const resist = h.asked.filter(a => a.prompt.step === "area.resist");
    expect(resist.map(a => a.flowId).sort()).toEqual(["flow1:t1", "flow1:t2"]);
    expect(resist.find(a => a.flowId === "flow1:t1").audience).toEqual(["owner-t1", "gm"]);
    expect(resist.find(a => a.flowId === "flow1:t2").audience).toEqual(["owner-t2", "gm"]);
    expect(h.awaited).toContain("flow1:t1|area.resist");
    expect(h.awaited).toContain("flow1:t2|area.resist");
  });

  it("shows one result toast with a pass or fail line per target, after the attack toast", async () => {
    const h = makeDeps({
      results: { [resistKey("t1")]: done(3, true), [resistKey("t2")]: done(0, false), [applyKey("t2")]: applied("t2") },
    });
    await runAreaFlow(h.deps, { attack: attackOf() });
    expect(types(h.emitted).slice(0, 2)).toEqual(["area.attack", "area.result"]);
    const lines = h.emitted[1].display.lines;
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("EX2E.LiveAreaLinePassed");
    expect(lines[1]).toContain("EX2E.LiveAreaLineFailed");
  });

  it("shows the damage dice and the attack toast first", async () => {
    const h = makeDeps({ results: { [resistKey("t1")]: done(3, true), [resistKey("t2")]: done(3, true) } });
    const dice = [];
    h.deps.showDice = async (r, u) => { dice.push([r, u]); };
    await runAreaFlow(h.deps, { attack: attackOf(), diceRoll: "ROLL" });
    expect(dice).toEqual([["ROLL", ["owner-t1", "owner-t2", "gm", "u1"]]]);
    expect(h.emitted[0].type).toBe("area.attack");
    expect(h.emitted[0].display.lines.join("|")).toContain('"count":2');
  });

  it("a target that times out counts as not resisted and gets the apply prompt", async () => {
    const h = makeDeps({
      results: { [resistKey("t1")]: done(3, true), [resistKey("t2")]: { timedOut: true }, [applyKey("t2")]: applied("t2") },
    });
    await runAreaFlow(h.deps, { attack: attackOf() });
    expect(h.emitted.find(e => e.type === "area.result").display.lines[1]).toContain("EX2E.LiveAreaLineNoAnswer");
    expect(h.asked.filter(a => a.prompt.step === "area.apply").map(a => a.flowId)).toEqual(["flow1:t2"]);
  });

  it("a cancelled prompt or an error also counts as not resisted; an error adds a notice", async () => {
    const h = makeDeps({
      answers: { [resistKey("t1")]: { choice: null, cancelled: true } },
      results: { [resistKey("t2")]: { error: "boom" }, [applyKey("t1")]: applied("t1"), [applyKey("t2")]: applied("t2") },
    });
    await runAreaFlow(h.deps, { attack: attackOf() });
    expect(h.asked.filter(a => a.prompt.step === "area.apply")).toHaveLength(2);
    expect(h.emitted.some(e => e.type === "area.notice" && e.display.title.includes("EX2E.LiveStepFailed"))).toBe(true);
  });

  it("a null step value asks that target again; after the retry cap it counts as not resisted with a notice", async () => {
    const h = makeDeps({
      results: { [resistKey("t1")]: [{ value: null }, { value: null }, done(4, true)], [resistKey("t2")]: { value: null }, [applyKey("t2")]: applied("t2") },
    });
    await runAreaFlow(h.deps, { attack: attackOf() });
    expect(h.asked.filter(a => a.flowId === "flow1:t1" && a.prompt.step === "area.resist")).toHaveLength(3);
    expect(h.asked.filter(a => a.flowId === "flow1:t2" && a.prompt.step === "area.resist")).toHaveLength(AREA_RETRY_CAP);
    expect(h.emitted.some(e => e.type === "area.notice" && e.display.title.includes("EX2E.LiveAreaRetryCap"))).toBe(true);
    expect(h.emitted.find(e => e.type === "area.result").display.lines[0]).toContain("EX2E.LiveAreaLinePassed");
  });

  it("a missing target (not allowed to answer) counts as not resisted with a notice", async () => {
    const h = makeDeps({
      results: { [resistKey("t1")]: { value: { missing: true } }, [resistKey("t2")]: done(3, true), [applyKey("t1")]: applied("t1") },
    });
    await runAreaFlow(h.deps, { attack: attackOf() });
    expect(h.emitted.some(e => e.type === "area.notice" && e.display.title.includes("EX2E.LiveAreaMissing"))).toBe(true);
  });

  it("a target without responders is not asked and counts as not resisted", async () => {
    const h = makeDeps({ results: { [resistKey("t1")]: done(3, true), [applyKey("t2")]: applied("t2") } });
    h.deps.audiences.targets.t2 = [];
    await runAreaFlow(h.deps, { attack: attackOf() });
    expect(h.asked.filter(a => a.flowId === "flow1:t2")).toHaveLength(0);
    expect(h.emitted.find(e => e.type === "area.result").display.lines[1]).toContain("EX2E.LiveAreaLineNoAnswer");
  });
});

describe("runAreaFlow apply phase", () => {
  it("avoid: only the failed targets get the apply prompt, with the raw damage", async () => {
    const h = makeDeps({
      results: { [resistKey("t1")]: done(3, true), [resistKey("t2")]: done(0, false), [applyKey("t2")]: applied("t2") },
    });
    await runAreaFlow(h.deps, { attack: attackOf() });
    const apply = h.asked.filter(a => a.prompt.step === "area.apply");
    expect(apply).toHaveLength(1);
    expect(apply[0].flowId).toBe("flow1:t2");
    expect(apply[0].audience).toEqual(["owner-t2", "gm"]);
    expect(apply[0].payload.stepInput).toEqual({ targetId: "t2", damage: 6, damageType: "lethal" });
  });

  it("reduce: every target is asked, with raw damage minus its successes; a target left with 0 is not asked", async () => {
    const h = makeDeps({
      results: {
        [resistKey("t1")]: done(2, true), [resistKey("t2")]: done(6, true),
        [applyKey("t1")]: applied("t1"),
      },
    });
    await runAreaFlow(h.deps, { attack: attackOf({ areaResist: { pool: "stamina", difficulty: 1, effect: "reduce" } }) });
    const apply = h.asked.filter(a => a.prompt.step === "area.apply");
    expect(apply.map(a => [a.flowId, a.payload.stepInput.damage])).toEqual([["flow1:t1", 4]]);
  });

  it("reduce: every failed target takes at least the raw minus successes", async () => {
    const h = makeDeps({
      results: { [resistKey("t1")]: done(1, false), [resistKey("t2")]: done(0, false), [applyKey("t1")]: applied("t1"), [applyKey("t2")]: applied("t2") },
    });
    await runAreaFlow(h.deps, { attack: attackOf({ areaResist: { pool: "stamina", difficulty: 2, effect: "reduce" } }) });
    const damages = h.asked.filter(a => a.prompt.step === "area.apply").map(a => a.payload.stepInput.damage).sort();
    expect(damages).toEqual([5, 6]);
  });

  it("Apply emits a damage toast with a damage undo", async () => {
    const h = makeDeps({
      results: { [resistKey("t1")]: done(0, false), [resistKey("t2")]: done(3, true), [applyKey("t1")]: applied("t1") },
    });
    await runAreaFlow(h.deps, { attack: attackOf() });
    const dmg = h.emitted.filter(e => e.type === "area.damage");
    expect(dmg).toHaveLength(1);
    expect(dmg[0].audience).toEqual(["owner-t1", "owner-t2", "gm", "u1"]);
    expect(dmg[0].payload.undo).toEqual({ kind: "damage", targetId: "t1", targetName: "Bob", before: { h: "t1" } });
    expect(dmg[0].display.title).toContain("label:lethal");
  });

  it("Skip emits no damage toast", async () => {
    const h = makeDeps({
      answers: { [applyKey("t1")]: ans("skip") },
      results: { [resistKey("t1")]: done(0, false), [resistKey("t2")]: done(3, true), [applyKey("t1")]: { value: { skipped: true } } },
    });
    await runAreaFlow(h.deps, { attack: attackOf() });
    expect(h.emitted.filter(e => e.type === "area.damage")).toHaveLength(0);
  });

  it("an apply that did nothing (damage 0) emits no damage toast", async () => {
    const h = makeDeps({
      results: { [resistKey("t1")]: done(0, false), [resistKey("t2")]: done(3, true), [applyKey("t1")]: { value: { done: true, none: true } } },
    });
    await runAreaFlow(h.deps, { attack: attackOf() });
    expect(h.emitted.filter(e => e.type === "area.damage")).toHaveLength(0);
  });

  it("no failed target: no apply prompt", async () => {
    const h = makeDeps({ results: { [resistKey("t1")]: done(3, true), [resistKey("t2")]: done(3, true) } });
    await runAreaFlow(h.deps, { attack: attackOf() });
    expect(h.asked.filter(a => a.prompt.step === "area.apply")).toHaveLength(0);
  });
});

describe("runAreaFlow template prompt", () => {
  const passing = { [resistKey("t1")]: done(3, true), [resistKey("t2")]: done(3, true) };

  it("asks the GMs once at the end, after every damage toast", async () => {
    const h = makeDeps({ results: { ...passing, [resistKey("t1")]: done(0, false), [applyKey("t1")]: applied("t1"), "flow1|area.template": { value: { done: true, removed: true } } } });
    await runAreaFlow(h.deps, { attack: attackOf() });
    const tpl = h.asked.filter(a => a.prompt.step === "area.template");
    expect(tpl).toHaveLength(1);
    expect(tpl[0].audience).toEqual(["gm"]);
    expect(tpl[0].flowId).toBe("flow1");
    expect(h.asked.at(-1).prompt.step).toBe("area.template");
    expect(types(h.emitted).at(-1)).toBe("area.damage");
  });

  it("is not asked without a region", async () => {
    const h = makeDeps({ results: passing });
    await runAreaFlow(h.deps, { attack: attackOf({ regionId: null }) });
    expect(h.asked.filter(a => a.prompt.step === "area.template")).toHaveLength(0);
  });

  it("no GM connected: no prompt and a notice", async () => {
    const h = makeDeps({ results: passing, gms: [] });
    await runAreaFlow(h.deps, { attack: attackOf() });
    expect(h.asked.filter(a => a.prompt.step === "area.template")).toHaveLength(0);
    expect(h.emitted.at(-1).display.title).toContain("EX2E.LiveAreaTemplateNoGM");
  });

  it("a cancelled, timed out or failed template step gives a notice", async () => {
    for (const [res, key] of [[{ cancelled: true }, "EX2E.LiveAreaCancelled"], [{ timedOut: true }, "EX2E.LiveStepTimedOut"], [{ error: "x" }, "EX2E.LiveStepFailed"]]) {
      const h = makeDeps({ results: { ...passing, "flow1|area.template": res } });
      await runAreaFlow(h.deps, { attack: attackOf() });
      expect(h.emitted.at(-1).display.title).toContain(key);
    }
  });
});

describe("runAreaFlow ends", () => {
  it("ends the flow and every sub-flow in the normal path", async () => {
    const h = makeDeps({ results: { [resistKey("t1")]: done(3, true), [resistKey("t2")]: done(3, true) } });
    await runAreaFlow(h.deps, { attack: attackOf() });
    expect(h.created.sort()).toEqual(["flow1", "flow1:t1", "flow1:t2"]);
    expect(h.ended.sort()).toEqual(["flow1", "flow1:t1", "flow1:t2"]);
  });

  it("ends the flow when a call throws, with a failed notice", async () => {
    const h = makeDeps({});
    h.deps.live.ask = async () => { throw new Error("bad"); };
    await runAreaFlow(h.deps, { attack: attackOf() });
    expect(h.ended.sort()).toEqual(["flow1", "flow1:t1", "flow1:t2"]);
    expect(h.emitted.some(e => e.type === "area.notice" && e.display.title.includes("EX2E.LiveStepFailed"))).toBe(true);
  });

  it("deduplicates targets by id", async () => {
    const h = makeDeps({ results: { [resistKey("t1")]: done(3, true) } });
    await runAreaFlow(h.deps, { attack: attackOf({ areaTargets: [{ id: "t1", name: "Bob" }, { id: "t1", name: "Bob" }] }) });
    expect(h.asked.filter(a => a.prompt.step === "area.resist")).toHaveLength(1);
  });
});
