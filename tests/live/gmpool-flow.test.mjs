// tests/live/gmpool-flow.test.mjs
// runGmPoolFlow against a scripted fake of the live facade.
import { describe, it, expect } from "vitest";
import { runGmPoolFlow, GMPOOL_RETRY_CAP } from "../../module/live/gmpool-flow.mjs";

const t = (key, data) => (data ? `${key}|${JSON.stringify(data)}` : key);
const ans = choice => ({ choice, answeredBy: "x", cancelled: false });
const types = e => e.map(x => x.type);
const got = (actorId, successes) => ({ value: { actorId, successes } });

const ACTORS = {
  a2: { name: "Bo", userOwnsActor: true, pool: 5 },
  a3: { name: "Cy", userOwnsActor: true, pool: 5 },
  a4: { name: "Di", userOwnsActor: false, pool: 5 },
};

/** results: { "<subFlowId>": value or [values] }; the step is always gmpool.roll. */
function makeDeps({ results = {}, answers = {}, recipients = [{ id: "u2", name: "P2" }, { id: "u3", name: "P3" }], emitFail = null } = {}) {
  const emitted = [], asked = [], ended = [], created = [], awaited = [];
  let n = 0;
  const take = (map, key, fallback) => {
    const v = map[key];
    if (Array.isArray(v)) return v.length > 1 ? v.shift() : v[0];
    return v === undefined ? fallback : v;
  };
  const live = {
    flows: { create(o) { created.push(o.id ?? "flow1"); return { id: o.id ?? "flow1", ...o }; }, end(id) { ended.push(id); } },
    emit: async f => { if (emitFail?.(f)) throw new Error("emit failed"); emitted.push(f); return { id: `ev${++n}`, ...f }; },
    ask: async f => { asked.push(f); return take(answers, f.flowId, ans("roll")); },
    awaitResult: async (flowId, step) => { awaited.push(`${flowId}|${step}`); return take(results, flowId, { value: null }); },
    clearClaim: () => {},
  };
  const deps = {
    live, t, selfId: "u1", recipients, audiences: { board: ["gm", "u1"] },
    lookupActor: async id => ACTORS[id] ?? null,
  };
  return { deps, emitted, asked, ended, created, awaited };
}

const record = (extra = {}) => ({ description: "Climb", traits: ["strength"], traitLabels: ["Strength"], traitList: "Strength", difficulty: 2, rolls: [], ...extra });
const board = e => e.filter(x => x.type === "gmpool.board");

describe("runGmPoolFlow prompts", () => {
  it("asks each recipient on their own sub-flow, to that user only", async () => {
    const h = makeDeps({ results: { "flow1:u2": got("a2", 3), "flow1:u3": got("a3", 0) } });
    await runGmPoolFlow(h.deps, { record: record() });
    expect(h.asked.map(a => a.flowId).sort()).toEqual(["flow1:u2", "flow1:u3"]);
    expect(h.asked.find(a => a.flowId === "flow1:u2").audience).toEqual(["u2"]);
    expect(h.asked.find(a => a.flowId === "flow1:u3").audience).toEqual(["u3"]);
    expect(h.asked.every(a => a.prompt.step === "gmpool.roll")).toBe(true);
    expect(h.awaited).toContain("flow1:u2|gmpool.roll");
  });

  it("asks everyone at the same time (the second ask is made before the first answer)", async () => {
    const h = makeDeps({ results: { "flow1:u2": got("a2", 3), "flow1:u3": got("a3", 0) } });
    let release; const gate = new Promise(r => { release = r; });
    h.deps.live.ask = async f => { h.asked.push(f); if (h.asked.length >= 2) release(); await gate; return ans("roll"); };
    await runGmPoolFlow(h.deps, { record: record() });
    expect(h.asked).toHaveLength(2);
  });
});

describe("runGmPoolFlow board and rows", () => {
  it("a valid answer adds a row and updates the board in place with the full lines", async () => {
    const h = makeDeps({ results: { "flow1:u2": got("a2", 3), "flow1:u3": got("a3", 1) } });
    await runGmPoolFlow(h.deps, { record: record() });
    const b = board(h.emitted);
    expect(b).toHaveLength(3); // create, update after u2, update after u3
    expect(b[0].payload?.boardId).toBeUndefined();
    expect(b[0].audience).toEqual(["gm", "u1"]);
    const firstId = "ev1";
    expect(b[1].payload.boardId).toBe(firstId);
    expect(b[1].display.lines).toHaveLength(1);
    expect(b[2].payload.boardId).toBe(firstId);
    expect(b[2].display.lines).toHaveLength(2);
    expect(b[2].display.lines[0]).toContain("Bo");
    expect(b[2].display.lines[0]).toContain("LiveGmPoolRowPass");
    expect(b[2].display.lines[1]).toContain("LiveGmPoolRowFail");
    expect(b[2].audience).toEqual(["gm", "u1"]);
  });

  it("summary has the pass count and no boardId", async () => {
    const h = makeDeps({ results: { "flow1:u2": got("a2", 3), "flow1:u3": got("a3", 1) } });
    await runGmPoolFlow(h.deps, { record: record() });
    const s = h.emitted.find(e => e.type === "gmpool.summary");
    expect(s.payload.boardId).toBeUndefined();
    expect(s.display.lines.join(" ")).toContain("\"passes\":1");
    expect(s.display.lines.join(" ")).toContain("\"rolled\":2");
    expect(h.emitted.at(-1)).toBe(s);
  });
});

describe("runGmPoolFlow rejected answers", () => {
  it("a duplicate actor adds a notice and no row", async () => {
    const h = makeDeps({ results: { "flow1:u2": got("a2", 3), "flow1:u3": got("a2", 3) } });
    await runGmPoolFlow(h.deps, { record: record() });
    expect(board(h.emitted).at(-1).display.lines).toHaveLength(1);
    const n = h.emitted.filter(e => e.type === "gmpool.notice");
    expect(n).toHaveLength(1);
    expect(n[0].display.title).toContain("LiveGmPoolReasonAlreadyRolled");
  });

  it("an unlisted actor adds a notice and no row", async () => {
    const h = makeDeps({ results: { "flow1:u2": got("a2", 3), "flow1:u3": got("a3", 3) } });
    await runGmPoolFlow(h.deps, { record: record({ actorIds: ["a2"] }) });
    expect(board(h.emitted).at(-1).display.lines).toHaveLength(1);
    expect(h.emitted.find(e => e.type === "gmpool.notice").display.title).toContain("LiveGmPoolReasonNotListed");
  });

  it("an actor the user does not own adds a notice and no row", async () => {
    const h = makeDeps({ recipients: [{ id: "u2", name: "P2" }], results: { "flow1:u2": got("a4", 1) } });
    await runGmPoolFlow(h.deps, { record: record() });
    expect(board(h.emitted)).toHaveLength(1);
    expect(h.emitted.find(e => e.type === "gmpool.notice").display.title).toContain("LiveGmPoolReasonNotOwner");
  });

  it("successes over the cap add a notice and no row", async () => {
    const h = makeDeps({ recipients: [{ id: "u2", name: "P2" }], results: { "flow1:u2": got("a2", 11) } }); // pool 5 -> cap 10
    await runGmPoolFlow(h.deps, { record: record() });
    expect(board(h.emitted)).toHaveLength(1);
    expect(h.emitted.find(e => e.type === "gmpool.notice").display.title).toContain("LiveGmPoolReasonBadSuccesses");
  });
});

describe("runGmPoolFlow no answer", () => {
  it("a timed out prompt counts as no roll", async () => {
    const h = makeDeps({ results: { "flow1:u2": { timedOut: true }, "flow1:u3": got("a3", 3) } });
    await runGmPoolFlow(h.deps, { record: record() });
    const s = h.emitted.find(e => e.type === "gmpool.summary");
    expect(s.display.lines.join(" ")).toContain("\"rolled\":1");
    expect(s.display.lines.join(" ")).toContain("\"total\":2");
    expect(board(h.emitted).at(-1).display.lines).toHaveLength(1);
  });

  it("a cancelled prompt counts as no roll", async () => {
    const h = makeDeps({ answers: { "flow1:u2": { cancelled: true } }, results: { "flow1:u3": got("a3", 3) } });
    await runGmPoolFlow(h.deps, { record: record() });
    expect(h.emitted.find(e => e.type === "gmpool.summary").display.lines.join(" ")).toContain("\"rolled\":1");
  });

  it("a null step value is asked again, up to the retry cap, then given up with a notice", async () => {
    const h = makeDeps({ recipients: [{ id: "u2", name: "P2" }], results: { "flow1:u2": { value: null } } });
    await runGmPoolFlow(h.deps, { record: record() });
    expect(h.asked).toHaveLength(GMPOOL_RETRY_CAP);
    expect(GMPOOL_RETRY_CAP).toBe(3);
    expect(types(h.emitted)).toContain("gmpool.notice");
    expect(h.emitted.find(e => e.type === "gmpool.summary").display.lines.join(" ")).toContain("\"rolled\":0");
  });

  it("a step that reports missing adds a notice and is not asked again", async () => {
    const h = makeDeps({ recipients: [{ id: "u2", name: "P2" }], results: { "flow1:u2": { value: { missing: true } } } });
    await runGmPoolFlow(h.deps, { record: record() });
    expect(h.asked).toHaveLength(1);
    expect(types(h.emitted)).toContain("gmpool.notice");
  });

  it("a step error adds a notice", async () => {
    const h = makeDeps({ recipients: [{ id: "u2", name: "P2" }], results: { "flow1:u2": { error: "boom" } } });
    await runGmPoolFlow(h.deps, { record: record() });
    expect(h.emitted.find(e => e.type === "gmpool.notice").display.title).toContain("boom");
  });
});

describe("runGmPoolFlow cleanup", () => {
  it("ends the flow and every sub-flow after a normal run", async () => {
    const h = makeDeps({ results: { "flow1:u2": got("a2", 3), "flow1:u3": got("a3", 3) } });
    await runGmPoolFlow(h.deps, { record: record() });
    expect(h.ended.sort()).toEqual(["flow1", "flow1:u2", "flow1:u3"]);
  });

  it("ends the flow and every sub-flow when an emit throws", async () => {
    const h = makeDeps({ results: { "flow1:u2": got("a2", 3), "flow1:u3": got("a3", 3) }, emitFail: f => f.type === "gmpool.summary" });
    await runGmPoolFlow(h.deps, { record: record() });
    expect(h.ended.sort()).toEqual(["flow1", "flow1:u2", "flow1:u3"]);
  });

  it("with no recipients it still ends cleanly and asks nobody", async () => {
    const h = makeDeps({ recipients: [] });
    await runGmPoolFlow(h.deps, { record: record() });
    expect(h.ended).toEqual(["flow1"]);
    expect(h.asked).toHaveLength(0);
  });
});
