// tests/live/button-card-flow.test.mjs
import { describe, it, expect, vi } from "vitest";
import { runButtonCardFlow } from "../../module/live/button-card-flow.mjs";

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
  return { deps: { live, t, selfId: "u1", audiences: { prompt: ["gm"], all: ["gm", "u1"] }, fallback }, emitted, asked, ended, fallback };
}
const ans = choice => ({ choice, answeredBy: "gm", cancelled: false });
const flux = { actorId: "a1", actorName: "Ana", tier: "burning", tierLabel: "Burning", intervalText: "i", soakText: "s", rangeText: "r" };
const gremlin = { actorId: "a1", actorName: "Ana" };
const flurry = {
  actorId: "a1", actorName: "Ana", dicePenalty: 1, dvPenalty: 1,
  attacks: [{ index: 0, name: "A", weaponId: "w1", modeIndex: 0 }, { index: 1, name: "B", weaponId: "w2", modeIndex: 0 }],
};

describe("runButtonCardFlow: flux", () => {
  it("asks the prompt audience, then toasts the result to everyone", async () => {
    const { deps, asked, emitted, ended, fallback } = makeDeps({ answers: [ans("apply")], results: [{ value: { done: true, count: 2 } }] });
    await runButtonCardFlow(deps, { kind: "flux", data: flux });
    expect(asked).toHaveLength(1);
    expect(asked[0].audience).toEqual(["gm"]);
    expect(asked[0].prompt.step).toBe("btn.flux");
    expect(emitted.map(e => e.type)).toEqual(["flux.result"]);
    expect(emitted[0].audience).toEqual(["gm", "u1"]);
    expect(emitted[0].display.title).toBe('EX2E.LiveFluxApplied|{"actor":"Ana","count":2}');
    expect(ended).toEqual(["flow1"]);
    expect(fallback).not.toHaveBeenCalled();
  });

  it("Skip shows a skipped notice and no fallback", async () => {
    const { deps, emitted, fallback } = makeDeps({ answers: [ans("skip")], results: [{ value: { skipped: true } }] });
    await runButtonCardFlow(deps, { kind: "flux", data: flux });
    expect(emitted.map(e => e.display.title)).toEqual(['EX2E.LiveFluxSkipped|{"actor":"Ana"}']);
    expect(fallback).not.toHaveBeenCalled();
  });

  it("cancelled, timed out or missing: a notice, then the fallback card", async () => {
    for (const [res, title] of [
      [{ cancelled: true }, "EX2E.LiveFluxCancelled"],
      [{ timedOut: true }, "EX2E.LiveFluxTimedOut"],
      [{ value: { missing: true } }, "EX2E.LiveFluxMissing"],
    ]) {
      const { deps, emitted, fallback } = makeDeps({ answers: [ans("apply")], results: [res] });
      await runButtonCardFlow(deps, { kind: "flux", data: flux });
      expect(emitted.map(e => e.display.title)).toEqual([`${title}|{"actor":"Ana"}`]);
      expect(fallback).toHaveBeenCalledOnce();
    }
  });

  it("a cancelled prompt posts the fallback too", async () => {
    const { deps, emitted, fallback } = makeDeps({ answers: [{ choice: null, cancelled: true }], results: [] });
    await runButtonCardFlow(deps, { kind: "flux", data: flux });
    expect(emitted).toHaveLength(1);
    expect(fallback).toHaveBeenCalledOnce();
  });

  it("a step error shows the failure and does not post the fallback", async () => {
    const { deps, emitted, fallback } = makeDeps({ answers: [ans("apply")], results: [{ error: "boom" }] });
    await runButtonCardFlow(deps, { kind: "flux", data: flux });
    expect(emitted.map(e => e.display.title)).toEqual(['EX2E.LiveStepFailed|{"error":"boom"}']);
    expect(fallback).not.toHaveBeenCalled();
  });

  it("a throwing fallback or emit still ends the flow", async () => {
    const a = makeDeps({ answers: [ans("apply")], results: [{ cancelled: true }], fallback: vi.fn(async () => { throw new Error("x"); }) });
    await runButtonCardFlow(a.deps, { kind: "flux", data: flux });
    expect(a.ended).toEqual(["flow1"]);
    const b = makeDeps({ answers: [ans("apply")], results: [{ value: { done: true, count: 1 } }] });
    b.deps.live.emit = async () => { throw new Error("nope"); };
    await runButtonCardFlow(b.deps, { kind: "flux", data: flux });
    expect(b.ended).toEqual(["flow1"]);
  });
});

describe("runButtonCardFlow: gremlin", () => {
  it("Convert shows no extra toast (the handler posted the notice)", async () => {
    const { deps, asked, emitted, fallback } = makeDeps({ answers: [ans("convert")], results: [{ value: { done: true, tokens: 1 } }] });
    await runButtonCardFlow(deps, { kind: "gremlin", data: gremlin });
    expect(asked[0].prompt.step).toBe("btn.gremlin");
    expect(emitted).toEqual([]);
    expect(fallback).not.toHaveBeenCalled();
  });

  it("Skip shows a skipped notice", async () => {
    const { deps, emitted } = makeDeps({ answers: [ans("skip")], results: [{ value: { skipped: true } }] });
    await runButtonCardFlow(deps, { kind: "gremlin", data: gremlin });
    expect(emitted.map(e => e.display.title)).toEqual(['EX2E.LiveGremlinSkipped|{"actor":"Ana"}']);
  });

  it("a timeout gives the fallback card so the actor can still be converted", async () => {
    const { deps, fallback } = makeDeps({ answers: [ans("convert")], results: [{ timedOut: true }] });
    await runButtonCardFlow(deps, { kind: "gremlin", data: gremlin });
    expect(fallback).toHaveBeenCalledOnce();
  });
});

describe("runButtonCardFlow: flurry", () => {
  it("asks again with the remaining attacks until every attack is used", async () => {
    const { deps, asked, emitted, ended } = makeDeps({
      answers: [ans("0"), ans("1")],
      results: [{ value: { done: true, index: 0, fired: true } }, { value: { done: true, index: 1, fired: true } }],
    });
    await runButtonCardFlow(deps, { kind: "flurry", data: flurry });
    expect(asked).toHaveLength(2);
    expect(asked[0].prompt.choices.map(c => c.id)).toEqual(["0", "1", "done"]);
    expect(asked[1].prompt.choices.map(c => c.id)).toEqual(["1", "done"]);
    expect(emitted).toEqual([]);
    expect(ended).toEqual(["flow1"]);
  });

  it("an attack that did not fire (dialog closed) is offered again", async () => {
    const { deps, asked } = makeDeps({
      answers: [ans("0"), ans("0"), ans("1")],
      results: [{ value: { done: true, index: 0, fired: false } }, { value: { done: true, index: 0, fired: true } }, { value: { done: true, index: 1, fired: true } }],
    });
    await runButtonCardFlow(deps, { kind: "flurry", data: flurry });
    expect(asked).toHaveLength(3);
    expect(asked[1].prompt.choices.map(c => c.id)).toEqual(["0", "1", "done"]);
    expect(asked[2].prompt.choices.map(c => c.id)).toEqual(["1", "done"]);
  });

  it("Done stops and toasts that the flurry is closed", async () => {
    const { deps, asked, emitted } = makeDeps({
      answers: [ans("0"), ans("done")],
      results: [{ value: { done: true, index: 0, fired: true } }, { value: { skipped: true } }],
    });
    await runButtonCardFlow(deps, { kind: "flurry", data: flurry });
    expect(asked).toHaveLength(2);
    expect(emitted.map(e => e.display.title)).toEqual(['EX2E.LiveFlurrySkipped|{"actor":"Ana"}']);
  });

  it("an expired flurry stops with a notice", async () => {
    const { deps, emitted, fallback } = makeDeps({ answers: [ans("0")], results: [{ value: { expired: true } }] });
    await runButtonCardFlow(deps, { kind: "flurry", data: flurry });
    expect(emitted.map(e => e.display.title)).toEqual(['EX2E.LiveFlurryExpired|{"actor":"Ana"}']);
    expect(fallback).not.toHaveBeenCalled();
  });

  it("a cancel in the first round posts the fallback card; in a later round it only toasts", async () => {
    const first = makeDeps({ answers: [{ choice: null, cancelled: true }], results: [] });
    await runButtonCardFlow(first.deps, { kind: "flurry", data: flurry });
    expect(first.fallback).toHaveBeenCalledOnce();

    const later = makeDeps({ answers: [ans("0"), { choice: null, cancelled: true }], results: [{ value: { done: true, index: 0, fired: true } }] });
    await runButtonCardFlow(later.deps, { kind: "flurry", data: flurry });
    expect(later.fallback).not.toHaveBeenCalled();
    expect(later.emitted.map(e => e.display.title)).toEqual(['EX2E.LiveFlurryCancelled|{"actor":"Ana"}']);
  });

  it("stops after too many rounds that fire nothing", async () => {
    const n = 8;
    const { deps, asked, emitted } = makeDeps({
      answers: Array.from({ length: n }, () => ans("0")),
      results: Array.from({ length: n }, () => ({ value: { done: true, index: 0, fired: false } })),
    });
    await runButtonCardFlow(deps, { kind: "flurry", data: flurry });
    expect(asked.length).toBeLessThan(n);
    expect(emitted.map(e => e.display.title)).toEqual(['EX2E.LiveFlurryRetryCap|{"actor":"Ana"}']);
  });
});

const blasphemy = { actorName: 'Ana', infernalId: 'i1', infernalName: 'Ana', essence: 3, difficulty: 7, charmName: 'Dark Gift', charmImg: '', sceneName: 'Gate' };
describe('runButtonCardFlow: blasphemy', () => {
  it('Roll Sensing shows no extra toast (the sensing roll posts its own notices)', async () => {
    const { deps, asked, emitted, fallback } = makeDeps({ answers: [ans('roll')], results: [{ value: { done: true } }] });
    await runButtonCardFlow(deps, { kind: 'blasphemy', data: blasphemy });
    expect(asked).toHaveLength(1);
    expect(asked[0].prompt.step).toBe('btn.blasphemy');
    expect(emitted).toEqual([]);
    expect(fallback).not.toHaveBeenCalled();
  });
  it('Skip logs a skipped notice', async () => {
    const { deps, emitted } = makeDeps({ answers: [ans('skip')], results: [{ value: { skipped: true } }] });
    await runButtonCardFlow(deps, { kind: 'blasphemy', data: blasphemy });
    expect(emitted.map(e => e.display.title)).toEqual(['EX2E.LiveBlasphemySkipped|{"actor":"Ana"}']);
  });
  it('closing the prompt, a timeout or a missing actor logs a notice and asks only once', async () => {
    for (const [answer, results, title] of [
      [{ cancelled: true }, [], 'EX2E.LiveBlasphemyCancelled'],
      [ans('roll'), [{ timedOut: true }], 'EX2E.LiveBlasphemyTimedOut'],
      [ans('roll'), [{ value: { missing: true } }], 'EX2E.LiveBlasphemyMissing'],
    ]) {
      const { deps, asked, emitted } = makeDeps({ answers: [answer], results });
      await runButtonCardFlow(deps, { kind: 'blasphemy', data: blasphemy });
      expect(asked).toHaveLength(1);
      expect(emitted.map(e => e.display.title)).toEqual([title + '|{"actor":"Ana"}']);
    }
  });
});

const exhaustion = { actorId: 'u1', actorName: 'Legion', charged: true };
describe('runButtonCardFlow: exhaustion', () => {
  it('Roll shows no extra toast (the exhaustion roll posts its own unit action toast)', async () => {
    const { deps, asked, emitted } = makeDeps({ answers: [ans('roll')], results: [{ value: { done: true } }] });
    await runButtonCardFlow({ ...deps, fallback: undefined }, { kind: 'exhaustion', data: exhaustion });
    expect(asked).toHaveLength(1);
    expect(asked[0].prompt.step).toBe('btn.exhaustion');
    expect(asked[0].audience).toEqual(['gm']);
    expect(emitted).toEqual([]);
  });
  it('Skip logs a skipped notice naming the unit', async () => {
    const { deps, emitted } = makeDeps({ answers: [ans('skip')], results: [{ value: { skipped: true } }] });
    await runButtonCardFlow({ ...deps, fallback: undefined }, { kind: 'exhaustion', data: exhaustion });
    expect(emitted.map(e => e.display.title)).toEqual(['EX2E.LiveExhaustionSkipped|{"actor":"Legion"}']);
  });
  it('closing the prompt, a timeout or a missing unit logs a notice and asks once', async () => {
    for (const [answer, results, title] of [
      [{ cancelled: true }, [], 'EX2E.LiveExhaustionCancelled'],
      [ans('roll'), [{ timedOut: true }], 'EX2E.LiveExhaustionTimedOut'],
      [ans('roll'), [{ value: { missing: true } }], 'EX2E.LiveExhaustionMissing'],
    ]) {
      const { deps, asked, emitted } = makeDeps({ answers: [answer], results });
      await runButtonCardFlow({ ...deps, fallback: undefined }, { kind: 'exhaustion', data: exhaustion });
      expect(asked).toHaveLength(1);
      expect(emitted.map(e => e.display.title)).toEqual([title + '|{"actor":"Legion"}']);
    }
  });
});
