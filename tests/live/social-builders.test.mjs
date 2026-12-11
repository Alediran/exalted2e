// tests/live/social-builders.test.mjs
import { describe, it, expect } from "vitest";
import {
  SOCIAL_STEP, socialStepInput, socialAttackRolledFields, socialDefendPromptFields, socialResolvePromptFields,
  socialUndoRecord, socialResultFields, socialNoticeFields, socialDisbelievePromptFields,
} from "../../module/live/builders.mjs";

const t = (key, data) => (data ? key + JSON.stringify(data) : key);
const AUD = ["u1", "gm"];
const ctx = { flowId: "f1", audience: AUD, t };

const record = {
  defenderId: "d1", attackerId: "a1", rollSuccesses: 5, preStep2EffectiveMDV: 3, effectiveMDV: 3,
  hit: true, wpToResist: 2, perfectDefense: false, resolution: null,
  defenderMoteSpend: { peripheral: 2 }, attackerExcMoteCost: 4, attackerMoteType: "personal",
  appliedInfluenceEffectIds: ["e1"],
};

describe("SOCIAL_STEP", () => {
  it("has the three step keys and is frozen", () => {
    expect(SOCIAL_STEP).toEqual({ DEFEND: "social.defend", RESOLVE: "social.resolve", DISBELIEVE: "social.disbelieve" });
    expect(Object.isFrozen(SOCIAL_STEP)).toBe(true);
  });
});

describe("socialStepInput", () => {
  it("wraps the record", () => {
    expect(socialStepInput(record)).toEqual({ record });
  });
});

describe("socialAttackRolledFields", () => {
  it("builds the toast", () => {
    const f = socialAttackRolledFields(
      { attackerName: "Ana", defenderName: "Bob", intentLabel: "Build", rollSuccesses: 5, preStep2EffectiveMDV: 3, lines: ["x"] }, ctx);
    expect(f).toEqual({
      flowId: "f1", family: "attack", type: "social.rolled", audience: AUD,
      display: {
        title: 'EX2E.LiveSocialAttackTitle{"attacker":"Ana","defender":"Bob"}',
        lines: ['EX2E.LiveSocialIntentLine{"intent":"Build"}', 'EX2E.LiveSocialRolledLine{"successes":5,"mdv":3}', "x"],
        icon: "fa-solid fa-comments",
      },
      payload: { rollSuccesses: 5 },
    });
  });
});

describe("socialDefendPromptFields", () => {
  it("builds the defend prompt with one choice", () => {
    const f = socialDefendPromptFields({ record, attackerName: "Ana", defenderName: "Bob" }, ctx);
    expect(f).toMatchObject({ flowId: "f1", family: "attack", type: "social.defend", audience: AUD });
    expect(f.display.lines).toEqual(['EX2E.LiveSocialRolledLine{"successes":5,"mdv":3}']);
    expect(f.payload).toEqual({ stepInput: { record } });
    expect(f.prompt).toEqual({
      header: 'EX2E.LiveSocialDefendHeader{"attacker":"Ana","defender":"Bob","successes":5}',
      step: "social.defend",
      choices: [{ id: "defend", label: "EX2E.LiveSocialDefendChoice" }],
    });
  });
});

describe("socialResolvePromptFields", () => {
  it("offers Resist and Accept when affordable", () => {
    const f = socialResolvePromptFields({ record, attackerName: "Ana", defenderName: "Bob", canAfford: true }, ctx);
    expect(f.type).toBe("social.resolve");
    expect(f.prompt.step).toBe("social.resolve");
    expect(f.prompt.header).toBe('EX2E.LiveSocialResolveHeader{"defender":"Bob","wp":2}');
    expect(f.prompt.choices).toEqual([
      { id: "resist", label: 'EX2E.LiveSocialResistChoice{"wp":2}' },
      { id: "accept", label: "EX2E.LiveSocialAcceptChoice" },
    ]);
    expect(f.display.lines).toEqual([]);
  });
  it("hides Resist when unaffordable", () => {
    const f = socialResolvePromptFields({ record, attackerName: "Ana", defenderName: "Bob", canAfford: false }, ctx);
    expect(f.prompt.choices).toEqual([{ id: "accept", label: "EX2E.LiveSocialAcceptChoice" }]);
  });
});

describe("socialResolvePromptFields for Motivation Break", () => {
  const mb = { ...record, isMotivationBreak: true, targetMotivation: "Serve the Realm", campaignAttemptCount: 3 };
  it("offers Refuse and Break with a header naming the motivation and attempt", () => {
    const f = socialResolvePromptFields({ record: mb, attackerName: "Ana", defenderName: "Bob", canAfford: true, canRefuse: true }, ctx);
    expect(f.prompt.header).toBe('EX2E.LiveSocialBreakHeader{"defender":"Bob","motivation":"Serve the Realm","attempt":3}');
    expect(f.prompt.choices).toEqual([
      { id: "refuse", label: "EX2E.LiveSocialRefuseChoice" },
      { id: "break", label: "EX2E.LiveSocialBreakChoice" },
    ]);
  });
  it("omits Refuse when the defender has no permanent Willpower", () => {
    const f = socialResolvePromptFields({ record: mb, attackerName: "Ana", defenderName: "Bob", canAfford: true, canRefuse: false }, ctx);
    expect(f.prompt.choices).toEqual([{ id: "break", label: "EX2E.LiveSocialBreakChoice" }]);
  });
});

describe("socialDisbelievePromptFields", () => {
  it("builds a GM prompt with Roll and Skip", () => {
    const f = socialDisbelievePromptFields({ record, attackerName: "Ana", defenderName: "Bob" }, ctx);
    expect(f).toMatchObject({ flowId: "f1", family: "attack", type: "social.disbelieve", audience: AUD });
    expect(f.payload).toEqual({ stepInput: { record } });
    expect(f.prompt).toEqual({
      header: 'EX2E.LiveSocialDisbelieveHeader{"attacker":"Ana","defender":"Bob"}',
      step: "social.disbelieve",
      choices: [
        { id: "roll", label: "EX2E.LiveSocialDisbelieveRoll" },
        { id: "skip", label: "EX2E.LiveButtonSkipChoice" },
      ],
    });
  });
});

describe("socialAttackRolledFields target motivation", () => {
  it("adds a line for a Motivation Break", () => {
    const f = socialAttackRolledFields({ attackerName: "A", defenderName: "B", intentLabel: "Break", rollSuccesses: 4, preStep2EffectiveMDV: 3, targetMotivation: "Serve" }, ctx);
    expect(f.display.lines).toContain('EX2E.LiveSocialTargetMotivationLine{"motivation":"Serve"}');
  });
  it("adds none otherwise", () => {
    const f = socialAttackRolledFields({ attackerName: "A", defenderName: "B", intentLabel: "Build", rollSuccesses: 4, preStep2EffectiveMDV: 3 }, ctx);
    expect(f.display.lines).toHaveLength(2);
  });
});

describe("socialUndoRecord", () => {
  it("maps the ledger fields", () => {
    expect(socialUndoRecord(record)).toEqual({
      actorId: "d1", defenderId: "d1", attackerId: "a1", resolution: null,
      defenderMoteSpend: { peripheral: 2 }, attackerExcMoteCost: 4, attackerMoteType: "personal",
      appliedInfluenceEffectIds: ["e1"],
      defenderPermWpDelta: null, brokenInThisAttack: false, brokenFromMotivation: null, isMotivationBreak: false,
    });
  });
  it("carries the Motivation Break fields", () => {
    const delta = { maxDelta: -1, valueDelta: -1 };
    expect(socialUndoRecord({ ...record, isMotivationBreak: true, defenderPermWpDelta: delta })).toMatchObject({
      isMotivationBreak: true, defenderPermWpDelta: delta, brokenInThisAttack: false, brokenFromMotivation: null,
    });
    expect(socialUndoRecord({ ...record, isMotivationBreak: true, brokenInThisAttack: true, brokenFromMotivation: "Old" })).toMatchObject({
      brokenInThisAttack: true, brokenFromMotivation: "Old",
    });
  });
  it("applies defaults", () => {
    expect(socialUndoRecord({ defenderId: "d", attackerId: "a" })).toMatchObject({
      resolution: null, defenderMoteSpend: null, attackerExcMoteCost: 0, attackerMoteType: "peripheral", appliedInfluenceEffectIds: [],
    });
  });
});

describe("socialResultFields", () => {
  const run = rec => socialResultFields({ record: rec, defenderName: "Bob" }, ctx);
  const title = key => `EX2E.LiveSocialResultTitle{"outcome":"${key}"}`;

  it("perfect defense", () => {
    const f = run({ ...record, perfectDefense: true });
    expect(f.type).toBe("social.result");
    expect(f.payload.outcome).toBe("perfect-defended");
    expect(f.display.title).toBe(title("EX2E.LiveSocialOutcomePerfectDefended"));
    expect(f.display.lines).toEqual(['EX2E.LiveSocialPerfectDefense{"defender":"Bob"}']);
    expect(f.payload.undo).toEqual({ kind: "social", record: socialUndoRecord({ ...record, perfectDefense: true }) });
    expect(f.display.icon).toBe("fa-solid fa-comments");
  });
  it("miss", () => {
    const f = run({ ...record, hit: false, rollSuccesses: 2, effectiveMDV: 3 });
    expect(f.payload.outcome).toBe("miss");
    expect(f.display.title).toBe(title("EX2E.LiveSocialOutcomeMiss"));
    expect(f.display.lines).toEqual(['EX2E.LiveSocialMiss{"net":0}']);
  });
  it("resisted via motes", () => {
    const f = run({ ...record, resolution: { outcome: "resisted-via-motes" } });
    expect(f.payload.outcome).toBe("resisted-via-motes");
    expect(f.display.title).toBe(title("EX2E.LiveSocialOutcomeResistedViaMotes"));
    expect(f.display.lines).toEqual(['EX2E.LiveSocialResistedMotes{"defender":"Bob"}']);
  });
  it("resisted", () => {
    const f = run({ ...record, resolution: { outcome: "resisted", wpSpentByDefender: 2 } });
    expect(f.payload.outcome).toBe("resisted");
    expect(f.display.title).toBe(title("EX2E.LiveSocialOutcomeResisted"));
    expect(f.display.lines).toEqual(['EX2E.LiveSocialResisted{"defender":"Bob","wp":2}']);
  });
  it("accepted narration by default", () => {
    const f = run({ ...record, resolution: null });
    expect(f.payload.outcome).toBe("accepted-narration");
    expect(f.display.title).toBe(title("EX2E.LiveSocialOutcomeAcceptedNarration"));
    expect(f.display.lines).toEqual(['EX2E.LiveSocialAccepted{"defender":"Bob"}']);
  });
  it("accepted ablation", () => {
    const f = run({ ...record, resolution: { outcome: "accepted-ablation", erodedIntimacyName: "Love", ablationDamageAfter: 1 } });
    expect(f.display.title).toBe(title("EX2E.LiveSocialOutcomeAcceptedAblation"));
    expect(f.display.lines).toEqual([
      'EX2E.LiveSocialAccepted{"defender":"Bob"}',
      'EX2E.LiveSocialAblation{"intimacy":"Love","after":1}',
    ]);
  });
  it("accepted eroded", () => {
    const f = run({ ...record, resolution: {
      outcome: "accepted-eroded", erodedIntimacyName: "Love", erodedIntimacyStrengthBefore: 2, erodedIntimacyStrengthAfter: 1 } });
    expect(f.display.title).toBe(title("EX2E.LiveSocialOutcomeAcceptedEroded"));
    expect(f.display.lines[1]).toBe('EX2E.LiveSocialEroded{"intimacy":"Love","before":2,"after":1}');
  });
  it("accepted eroded with the intimacy removed", () => {
    const f = run({ ...record, resolution: { outcome: "accepted-eroded", erodedIntimacyName: "Love", intimacyDeletedOnErode: true } });
    expect(f.display.lines[1]).toBe('EX2E.LiveSocialRemoved{"intimacy":"Love"}');
  });
});

describe("socialResultFields for Motivation Break", () => {
  const mb = { ...record, isMotivationBreak: true, targetMotivation: "Serve", campaignAttemptCount: 2 };
  const run = rec => socialResultFields({ record: rec, defenderName: "Bob" }, ctx);
  it("break-refused", () => {
    const delta = { maxDelta: -1, valueDelta: -1 };
    const f = run({ ...mb, resolution: { outcome: "break-refused" }, defenderPermWpDelta: delta });
    expect(f.payload.outcome).toBe("break-refused");
    expect(f.display.title).toBe('EX2E.LiveSocialResultTitle{"outcome":"EX2E.LiveSocialOutcomeBreakRefused"}');
    expect(f.display.lines).toEqual(['EX2E.LiveSocialBreakRefused{"defender":"Bob"}', 'EX2E.LiveSocialCampaignLine{"attempt":2}']);
    expect(f.payload.undo.record.defenderPermWpDelta).toEqual(delta);
    expect(f.payload.undo.record.isMotivationBreak).toBe(true);
  });
  it("broken", () => {
    const f = run({ ...mb, resolution: { outcome: "broken" }, brokenInThisAttack: true, brokenFromMotivation: "Old" });
    expect(f.payload.outcome).toBe("broken");
    expect(f.display.title).toBe('EX2E.LiveSocialResultTitle{"outcome":"EX2E.LiveSocialOutcomeBroken"}');
    expect(f.display.lines).toEqual(['EX2E.LiveSocialBroken{"defender":"Bob","motivation":"Serve"}', 'EX2E.LiveSocialCampaignLine{"attempt":2}']);
    expect(f.payload.undo.record).toMatchObject({ brokenInThisAttack: true, brokenFromMotivation: "Old" });
  });
  it("a plain attack has no campaign line", () => {
    expect(run(record).display.lines).toEqual(['EX2E.LiveSocialAccepted{"defender":"Bob"}']);
  });
});

describe("socialNoticeFields", () => {
  it("builds a plain toast with data", () => {
    expect(socialNoticeFields("EX2E.LiveStepFailed", { error: "x" }, ctx)).toEqual({
      flowId: "f1", family: "attack", type: "social.notice", audience: AUD,
      display: { title: 'EX2E.LiveStepFailed{"error":"x"}', lines: [], icon: "fa-solid fa-comments" },
      payload: {},
    });
  });
  it("builds a plain toast without data", () => {
    expect(socialNoticeFields("EX2E.LiveSocialCancelled", undefined, ctx).display.title).toBe("EX2E.LiveSocialCancelled");
  });
});
