// tests/live/resist-flow.test.mjs
// runResistFlow against a scripted fake of the live facade.
import { describe, it, expect } from "vitest";
import { runResistFlow, RESIST_RETRY_CAP } from "../../module/live/resist-flow.mjs";

const t = (key, data) => (data ? `${key}|${JSON.stringify(data)}` : key);

function makeDeps({ answers, results }) {
  const emitted = [];
  const asked = [];
  const ended = [];
  const live = {
    flows: { create(o) { return { id: "flow1", ...o }; }, update() {}, end(id) { ended.push(id); } },
    emit: async f => { emitted.push(f); },
    ask: async f => { asked.push(f); return answers.shift(); },
    awaitResult: async () => results.shift(),
    clearClaim: () => {},
  };
  const deps = { live, t, selfId: "u1", audiences: { prompt: ["owner", "gm"], all: ["owner", "gm", "u1"] } };
  return { deps, emitted, asked, ended };
}

const statusData = {
  targetActorId: "t1", targetName: "Bob", attackerName: "Ana", charmName: "Venom", status: "Poison",
  resistPool: "@sta", resistDice: 3, onFail: "applyCrippling",
};
const hazardData = { actorId: "a1", actorName: "Bob", hazardName: "Lava", damagePool: "5", traumaType: "lethal", traumaLine: "x", difficulty: 3 };
const ans = { choice: "roll", answeredBy: "owner", cancelled: false };

describe("runResistFlow: status", () => {
  it("asks the prompt audience once, then shows the result toast to everyone", async () => {
    const { deps, asked, emitted, ended } = makeDeps({
      answers: [ans],
      results: [{ value: { done: true, resisted: false, autoFail: false, successes: 0, pool: 3 } }],
    });
    await runResistFlow(deps, { kind: "status", data: statusData });
    expect(asked).toHaveLength(1);
    expect(asked[0].audience).toEqual(["owner", "gm"]);
    expect(asked[0].prompt.step).toBe("resist.status");
    expect(emitted.map(e => e.type)).toEqual(["status.resistResult"]);
    expect(emitted[0].audience).toEqual(["owner", "gm", "u1"]);
    expect(emitted[0].display.title).toBe('EX2E.LiveStatusNotResisted|{"target":"Bob","status":"Poison"}');
    expect(ended).toEqual(["flow1"]);
  });

  it("Skip ends the flow with a skipped notice and no result toast", async () => {
    const { deps, emitted } = makeDeps({ answers: [{ ...ans, choice: "skip" }], results: [{ value: { skipped: true } }] });
    await runResistFlow(deps, { kind: "status", data: statusData });
    expect(emitted.map(e => e.type)).toEqual(["resist.notice"]);
    expect(emitted[0].display.title).toBe('EX2E.LiveResistSkipped|{"target":"Bob"}');
  });

  it("a cancelled prompt ends the flow with a notice", async () => {
    const { deps, emitted, ended } = makeDeps({ answers: [{ choice: null, cancelled: true }], results: [] });
    await runResistFlow(deps, { kind: "status", data: statusData });
    expect(emitted.map(e => e.display.title)).toEqual(["EX2E.LiveResistCancelled"]);
    expect(ended).toEqual(["flow1"]);
  });

  it("a timed out, cancelled or failed step ends the flow with a notice", async () => {
    for (const [res, title] of [
      [{ timedOut: true }, "EX2E.LiveResistTimedOut"],
      [{ cancelled: true }, "EX2E.LiveResistCancelled"],
      [{ error: "boom" }, 'EX2E.LiveStepFailed|{"error":"boom"}'],
    ]) {
      const { deps, emitted } = makeDeps({ answers: [ans], results: [res] });
      await runResistFlow(deps, { kind: "status", data: statusData });
      expect(emitted.map(e => e.display.title)).toEqual([title]);
    }
  });

  it("a missing actor ends the flow with a notice", async () => {
    const { deps, emitted } = makeDeps({ answers: [ans], results: [{ value: { missing: true } }] });
    await runResistFlow(deps, { kind: "status", data: statusData });
    expect(emitted.map(e => e.display.title)).toEqual(["EX2E.LiveResistMissing"]);
  });

  it("asks again when the roll was not made (null), then stops at the retry cap", async () => {
    const answers = Array.from({ length: 5 }, () => ans);
    const results = Array.from({ length: 5 }, () => ({ value: null }));
    const { deps, asked, emitted } = makeDeps({ answers, results });
    await runResistFlow(deps, { kind: "status", data: statusData });
    expect(RESIST_RETRY_CAP).toBe(3);
    expect(asked).toHaveLength(3);
    expect(emitted.map(e => e.display.title)).toEqual(["EX2E.LiveResistRetryCap"]);
  });

  it("a second ask can finish the flow", async () => {
    const { deps, asked, emitted } = makeDeps({
      answers: [ans, ans],
      results: [{ value: null }, { value: { done: true, resisted: true, autoFail: false, successes: 2 } }],
    });
    await runResistFlow(deps, { kind: "status", data: statusData });
    expect(asked).toHaveLength(2);
    expect(emitted.map(e => e.type)).toEqual(["status.resistResult"]);
  });

  it("ends the flow even when emit throws", async () => {
    const { deps, ended } = makeDeps({ answers: [ans], results: [{ value: { done: true, resisted: true, successes: 1 } }] });
    deps.live.emit = async () => { throw new Error("nope"); };
    await runResistFlow(deps, { kind: "status", data: statusData });
    expect(ended).toEqual(["flow1"]);
  });
});

describe("runResistFlow: hazard", () => {
  it("asks the hazard prompt and shows no extra toast on done (the handler posts its own notices)", async () => {
    const { deps, asked, emitted } = makeDeps({ answers: [ans], results: [{ value: { done: true, resisted: true, successes: 4 } }] });
    await runResistFlow(deps, { kind: "hazard", data: hazardData });
    expect(asked[0].prompt.step).toBe("resist.hazard");
    expect(emitted).toEqual([]);
  });

  it("Skip names the actor", async () => {
    const { deps, emitted } = makeDeps({ answers: [{ ...ans, choice: "skip" }], results: [{ value: { skipped: true } }] });
    await runResistFlow(deps, { kind: "hazard", data: hazardData });
    expect(emitted[0].display.title).toBe('EX2E.LiveResistSkipped|{"target":"Bob"}');
    expect(emitted[0].family).toBe("system");
  });
});
