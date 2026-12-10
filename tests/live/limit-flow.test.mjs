// tests/live/limit-flow.test.mjs
import { describe, it, expect, vi } from "vitest";
import { runLimitFlow } from "../../module/live/limit-flow.mjs";

const t = (key, data) => (data ? `${key}|${JSON.stringify(data)}` : key);

function makeDeps({ answers, results, fallback = vi.fn(async () => {}) }) {
  const emitted = [], asked = [], ended = [];
  const live = {
    flows: { create(o) { return { id: "flow1", ...o }; }, end(id) { ended.push(id); } },
    emit: async f => { emitted.push(f); },
    ask: async f => { asked.push(f); return answers.shift(); },
    awaitResult: async () => results.shift(),
    clearClaim: () => {},
  };
  return { deps: { live, t, selfId: "u1", audiences: { prompt: ["owner", "gm"], all: ["owner", "gm", "u1"] }, fallback }, emitted, asked, ended, fallback };
}
const ans = { choice: "full", answeredBy: "owner", cancelled: false };
const lb = { actorId: "a1", actorName: "Ana", virtueFlawId: "v1", virtueName: "Cruelty", localizedVirtue: "Compassion", virtueRating: 3 };
const av = { actorId: "a1", actorName: "Ana", pool: 5, stunt: 0, selectedVirtues: [] };

describe("runLimitFlow: limit break", () => {
  it("asks the prompt audience, then shows the result toast to everyone", async () => {
    const { deps, asked, emitted, ended, fallback } = makeDeps({
      answers: [ans], results: [{ value: { done: true, choice: "full", willpowerGained: 3 } }],
    });
    await runLimitFlow(deps, { kind: "break", data: lb });
    expect(asked).toHaveLength(1);
    expect(asked[0].audience).toEqual(["owner", "gm"]);
    expect(asked[0].prompt.step).toBe("limit.break");
    expect(emitted.map(e => e.type)).toEqual(["limit.breakResult"]);
    expect(emitted[0].audience).toEqual(["owner", "gm", "u1"]);
    expect(ended).toEqual(["flow1"]);
    expect(fallback).not.toHaveBeenCalled();
  });

  it("cancelled, timed out or missing: a notice, then the fallback card", async () => {
    for (const [res, title] of [
      [{ cancelled: true }, "EX2E.LiveLimitCancelled"],
      [{ timedOut: true }, "EX2E.LiveLimitTimedOut"],
      [{ value: { missing: true } }, "EX2E.LiveLimitMissing"],
    ]) {
      const { deps, emitted, fallback } = makeDeps({ answers: [ans], results: [res] });
      await runLimitFlow(deps, { kind: "break", data: lb });
      expect(emitted.map(e => e.display.title)).toEqual([title]);
      expect(fallback).toHaveBeenCalledOnce();
    }
  });

  it("a cancelled prompt posts the fallback too", async () => {
    const { deps, emitted, fallback } = makeDeps({ answers: [{ choice: null, cancelled: true }], results: [] });
    await runLimitFlow(deps, { kind: "break", data: lb });
    expect(emitted.map(e => e.display.title)).toEqual(["EX2E.LiveLimitCancelled"]);
    expect(fallback).toHaveBeenCalledOnce();
  });

  it("a step error shows the failure and does not post the fallback", async () => {
    const { deps, emitted, fallback } = makeDeps({ answers: [ans], results: [{ error: "boom" }] });
    await runLimitFlow(deps, { kind: "break", data: lb });
    expect(emitted.map(e => e.display.title)).toEqual(['EX2E.LiveStepFailed|{"error":"boom"}']);
    expect(fallback).not.toHaveBeenCalled();
  });

  it("a throwing fallback does not stop the flow from ending", async () => {
    const { deps, ended } = makeDeps({ answers: [ans], results: [{ cancelled: true }], fallback: vi.fn(async () => { throw new Error("x"); }) });
    await runLimitFlow(deps, { kind: "break", data: lb });
    expect(ended).toEqual(["flow1"]);
  });

  it("ends the flow even when emit throws", async () => {
    const { deps, ended } = makeDeps({ answers: [ans], results: [{ value: { done: true, choice: "partial" } }] });
    deps.live.emit = async () => { throw new Error("nope"); };
    await runLimitFlow(deps, { kind: "break", data: lb });
    expect(ended).toEqual(["flow1"]);
  });
});

describe("runLimitFlow: act of villainy", () => {
  it("Roll shows the result toast", async () => {
    const { deps, asked, emitted } = makeDeps({
      answers: [{ ...ans, choice: "roll" }], results: [{ value: { done: true, successes: 2, limitBefore: 6, limitAfter: 4 } }],
    });
    await runLimitFlow(deps, { kind: "villainy", data: av });
    expect(asked[0].prompt.step).toBe("limit.villainy");
    expect(emitted.map(e => e.type)).toEqual(["villainy.result"]);
    expect(emitted[0].display.title).toBe('EX2E.LiveVillainyResult|{"actor":"Ana","successes":2}');
  });

  it("Skip shows a skipped notice and no fallback", async () => {
    const { deps, emitted, fallback } = makeDeps({ answers: [{ ...ans, choice: "skip" }], results: [{ value: { skipped: true } }] });
    await runLimitFlow(deps, { kind: "villainy", data: av });
    expect(emitted.map(e => e.display.title)).toEqual(['EX2E.LiveVillainySkipped|{"actor":"Ana"}']);
    expect(fallback).not.toHaveBeenCalled();
  });

  it("a timeout gives the fallback card so the act can still be rolled", async () => {
    const { deps, fallback } = makeDeps({ answers: [ans], results: [{ timedOut: true }] });
    await runLimitFlow(deps, { kind: "villainy", data: av });
    expect(fallback).toHaveBeenCalledOnce();
  });
});
