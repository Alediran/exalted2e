// tests/live/social-flow.test.mjs
// runSocialFlow against a scripted fake of the live facade.
import { describe, it, expect } from "vitest";
import { runSocialFlow, applyStep2ToRecord, SOCIAL_RETRY_CAP } from "../../module/live/social-flow.mjs";

const t = (key, data) => (data ? `${key}|${JSON.stringify(data)}` : key);

function makeDeps({ answers, results, afford = true, refuse = true, gms = ["gm"] }) {
  const emitted = [], asked = [], ended = [];
  const live = {
    flows: { create(o) { return { id: "flow1", ...o }; }, update() {}, end(id) { ended.push(id); } },
    emit: async f => { emitted.push(f); },
    ask: async f => { asked.push(f); return answers.shift(); },
    awaitResult: async () => results.shift(),
    clearClaim: () => {},
  };
  const deps = {
    live, t, selfId: "u1", audiences: { prompt: ["owner", "gm"], all: ["owner", "gm", "u1"], gms },
    names: { attacker: "Ana", defender: "Bob" }, canAffordResist: () => afford, canRefuse: () => refuse,
  };
  return { deps, emitted, asked, ended };
}

const record = { attackerId: "a1", defenderId: "d1", rollSuccesses: 5, preStep2EffectiveMDV: 3, intent: "build" };
const ans = { choice: "defend", answeredBy: "owner", cancelled: false };
const step2 = (resolved, extra = {}) => ({
  dialogResult: { charmIds: [] }, activatedCharmIds: [], defenderMoteSpend: null, resolution: null,
  resolved: { effectiveMDV: 3, hit: true, wpToResist: 2, perfectDefense: false, motesResistApplied: false, ...resolved }, ...extra,
});
const types = e => e.map(x => x.type);

describe("applyStep2ToRecord", () => {
  it("copies the step 2 outcome onto the record", () => {
    const r = applyStep2ToRecord(record, step2({ hit: false, effectiveMDV: 4 }));
    expect(r).toMatchObject({ step2Resolved: true, hit: false, effectiveMDV: 4, wpToResist: 2, reversed: false, resolution: null });
  });
});

describe("runSocialFlow", () => {
  it("(a) a miss gives a result toast with a social undo and no resolve prompt", async () => {
    const { deps, emitted, asked, ended } = makeDeps({ answers: [ans], results: [{ value: step2({ hit: false }) }] });
    await runSocialFlow(deps, { record });
    expect(asked).toHaveLength(1);
    expect(asked[0].audience).toEqual(["owner", "gm"]);
    expect(types(emitted)).toEqual(["social.result"]);
    expect(emitted[0].payload.undo.kind).toBe("social");
    expect(emitted[0].audience).toEqual(["owner", "gm", "u1"]);
    expect(ended).toEqual(["flow1"]);
  });

  it("(b) a perfect defense gives a result toast and no resolve prompt", async () => {
    const { deps, emitted, asked } = makeDeps({ answers: [ans], results: [{ value: step2({ hit: false, perfectDefense: true }) }] });
    await runSocialFlow(deps, { record });
    expect(asked).toHaveLength(1);
    expect(emitted[0].payload.outcome).toBe("perfect-defended");
  });

  it("(c) a hit that is auto resolved (motes resist) skips the resolve prompt", async () => {
    const res = { outcome: "resisted-via-motes", wpSpentByDefender: 0 };
    const { deps, emitted, asked } = makeDeps({ answers: [ans], results: [{ value: step2({ hit: true }, { resolution: res }) }] });
    await runSocialFlow(deps, { record });
    expect(asked).toHaveLength(1);
    expect(emitted[0].payload.outcome).toBe("resisted-via-motes");
    expect(emitted[0].payload.undo.record.resolution).toEqual(res);
  });

  it("(d) a hit then a resolve value asks twice and the result carries the resolution", async () => {
    const res = { outcome: "resisted", wpSpentByDefender: 2 };
    const { deps, emitted, asked } = makeDeps({
      answers: [ans, { ...ans, choice: "resist" }],
      results: [{ value: step2({ hit: true }) }, { value: { resolution: res, appliedInfluenceEffectIds: ["e1"] } }],
    });
    await runSocialFlow(deps, { record });
    expect(asked.map(a => a.prompt.step)).toEqual(["social.defend", "social.resolve"]);
    expect(emitted[0].payload.outcome).toBe("resisted");
    expect(emitted[0].payload.undo.record.resolution).toEqual(res);
    expect(emitted[0].payload.undo.record.appliedInfluenceEffectIds).toEqual(["e1"]);
  });

  it("(e) the resolve prompt only offers Accept when the defender cannot afford Resist", async () => {
    const { deps, asked } = makeDeps({
      afford: false, answers: [ans, { ...ans, choice: "accept" }],
      results: [{ value: step2({ hit: true }) }, { value: { resolution: { outcome: "accepted-narration" } } }],
    });
    await runSocialFlow(deps, { record });
    expect(asked[1].prompt.choices.map(c => c.id)).toEqual(["accept"]);
  });

  it("(f) a null step value asks again, and the retry cap ends the flow with a notice", async () => {
    let h = makeDeps({ answers: [ans, ans, ans], results: [{ value: null }, { value: null }, { value: step2({ hit: false }) }] });
    await runSocialFlow(h.deps, { record });
    expect(h.asked).toHaveLength(3);
    expect(types(h.emitted)).toEqual(["social.result"]);

    h = makeDeps({ answers: Array(5).fill(ans), results: Array(5).fill({ value: null }) });
    await runSocialFlow(h.deps, { record });
    expect(h.asked).toHaveLength(SOCIAL_RETRY_CAP);
    expect(h.emitted.map(e => e.display.title)).toEqual(["EX2E.LiveSocialRetryCap"]);
    expect(h.ended).toEqual(["flow1"]);
  });

  it("(g) cancelled, timed out and failed results give a notice and end the flow", async () => {
    for (const [res, title] of [
      [{ cancelled: true }, "EX2E.LiveSocialCancelled"],
      [{ timedOut: true }, "EX2E.LiveStepTimedOut"],
      [{ error: "boom" }, 'EX2E.LiveStepFailed|{"error":"boom"}'],
      [{ value: { missing: true } }, "EX2E.LiveSocialMissing"],
    ]) {
      const { deps, emitted, ended } = makeDeps({ answers: [ans], results: [res] });
      await runSocialFlow(deps, { record });
      expect(emitted.map(e => e.display.title)).toEqual([title]);
      expect(ended).toEqual(["flow1"]);
    }
    const { deps, emitted, ended } = makeDeps({ answers: [{ choice: null, cancelled: true }], results: [] });
    await runSocialFlow(deps, { record });
    expect(emitted.map(e => e.display.title)).toEqual(["EX2E.LiveSocialCancelled"]);
    expect(ended).toEqual(["flow1"]);
  });

  it("(h) flows.end runs when a call throws", async () => {
    const { deps, emitted, ended } = makeDeps({ answers: [], results: [] });
    deps.live.ask = async () => { throw new Error("bad"); };
    await runSocialFlow(deps, { record });
    expect(emitted.map(e => e.display.title)).toEqual(['EX2E.LiveStepFailed|{"error":"bad"}']);
    expect(ended).toEqual(["flow1"]);
  });

  it("shows the dice and the rolled toast first when given", async () => {
    const { deps, emitted } = makeDeps({ answers: [ans], results: [{ value: step2({ hit: false }) }] });
    const dice = [];
    deps.showDice = async (r, u) => { dice.push([r, u]); };
    await runSocialFlow(deps, { record, diceRoll: "ROLL", rolled: { attackerName: "Ana", defenderName: "Bob", intentLabel: "Build", rollSuccesses: 5, preStep2EffectiveMDV: 3 } });
    expect(dice).toEqual([["ROLL", ["owner", "gm", "u1"]]]);
    expect(types(emitted)).toEqual(["social.rolled", "social.result"]);
    expect(emitted[0].flowId).toBe("flow1");
  });
});

describe("runSocialFlow Motivation Break", () => {
  const mb = { ...record, intent: "break-motivation", isMotivationBreak: true, targetMotivation: "Serve", campaignAttemptCount: 2 };

  it("offers Refuse and Break, and carries the Refuse permanent Willpower delta to the undo record", async () => {
    const delta = { maxDelta: -1, valueDelta: -1 };
    const { deps, emitted, asked } = makeDeps({
      answers: [ans, { ...ans, choice: "refuse" }],
      results: [{ value: step2({ hit: true }) }, { value: { resolution: { outcome: "break-refused" }, defenderPermWpDelta: delta } }],
    });
    await runSocialFlow(deps, { record: mb });
    expect(asked[1].prompt.choices.map(c => c.id)).toEqual(["refuse", "break"]);
    expect(asked[1].prompt.header).toContain("EX2E.LiveSocialBreakHeader");
    expect(emitted[0].payload.outcome).toBe("break-refused");
    expect(emitted[0].payload.undo.record).toMatchObject({ defenderPermWpDelta: delta, isMotivationBreak: true });
  });

  it("omits Refuse when the defender has no permanent Willpower", async () => {
    const { deps, asked } = makeDeps({
      refuse: false, answers: [ans, { ...ans, choice: "break" }],
      results: [{ value: step2({ hit: true }) }, { value: { resolution: { outcome: "broken" }, brokenInThisAttack: true, brokenFromMotivation: "Old" } }],
    });
    await runSocialFlow(deps, { record: mb });
    expect(asked[1].prompt.choices.map(c => c.id)).toEqual(["break"]);
  });

  it("Break stores brokenInThisAttack and brokenFromMotivation for the undo", async () => {
    const { deps, emitted } = makeDeps({
      answers: [ans, { ...ans, choice: "break" }],
      results: [{ value: step2({ hit: true }) }, { value: { resolution: { outcome: "broken" }, brokenInThisAttack: true, brokenFromMotivation: "Old" } }],
    });
    await runSocialFlow(deps, { record: mb });
    expect(emitted[0].payload.outcome).toBe("broken");
    expect(emitted[0].payload.undo.record).toMatchObject({ brokenInThisAttack: true, brokenFromMotivation: "Old" });
  });
});

describe("runSocialFlow Illusion", () => {
  const ill = { ...record, attackerCharmKeywords: ["Illusion"] };
  const accept = { value: { resolution: { outcome: "accepted-narration" }, appliedInfluenceEffectIds: ["e1"] } };
  const base = extra => ({
    answers: [ans, { ...ans, choice: "accept" }, { ...ans, choice: "roll" }],
    results: [{ value: step2({ hit: true }) }, accept, { value: { done: true, found: true } }], ...extra,
  });

  it("asks the GMs after the result toast, once", async () => {
    const { deps, emitted, asked } = makeDeps(base());
    await runSocialFlow(deps, { record: ill });
    expect(asked.map(a => a.prompt.step)).toEqual(["social.defend", "social.resolve", "social.disbelieve"]);
    expect(asked[2].audience).toEqual(["gm"]);
    expect(types(emitted)).toEqual(["social.result"]);
  });

  it("a skip ends the flow without a notice", async () => {
    const { deps, emitted, ended } = makeDeps(base({
      answers: [ans, { ...ans, choice: "accept" }, { ...ans, choice: "skip" }],
      results: [{ value: step2({ hit: true }) }, accept, { value: { skipped: true } }] }));
    await runSocialFlow(deps, { record: ill });
    expect(types(emitted)).toEqual(["social.result"]);
    expect(ended).toEqual(["flow1"]);
  });

  it("a null value is not asked again", async () => {
    const { deps, asked } = makeDeps(base({
      answers: [ans, { ...ans, choice: "accept" }, ans, ans],
      results: [{ value: step2({ hit: true }) }, accept, { value: null }, { value: null }] }));
    await runSocialFlow(deps, { record: ill });
    expect(asked.filter(a => a.prompt.step === "social.disbelieve")).toHaveLength(1);
  });

  it("no GM connected: no prompt, a notice line", async () => {
    const { deps, emitted, asked } = makeDeps(base({ gms: [] }));
    await runSocialFlow(deps, { record: ill });
    expect(asked).toHaveLength(2);
    expect(emitted.map(e => e.display.title)).toEqual([emitted[0].display.title, "EX2E.LiveSocialIllusionNoGM"]);
    expect(emitted[0].type).toBe("social.result");
  });

  it("no prompt without an applied marker or without the Illusion keyword", async () => {
    let h = makeDeps({ answers: [ans, { ...ans, choice: "accept" }],
      results: [{ value: step2({ hit: true }) }, { value: { resolution: { outcome: "accepted-narration" }, appliedInfluenceEffectIds: [] } }] });
    await runSocialFlow(h.deps, { record: ill });
    expect(h.asked).toHaveLength(2);
    h = makeDeps({ answers: [ans, { ...ans, choice: "accept" }], results: [{ value: step2({ hit: true }) }, accept] });
    await runSocialFlow(h.deps, { record });
    expect(h.asked).toHaveLength(2);
  });

  it("a cancelled or timed out GM prompt gives a notice", async () => {
    const { deps, emitted } = makeDeps(base({
      results: [{ value: step2({ hit: true }) }, accept, { timedOut: true }] }));
    await runSocialFlow(deps, { record: ill });
    expect(emitted.map(e => e.display.title).at(-1)).toBe("EX2E.LiveStepTimedOut");
  });
});
