// tests/live/social-builders.test.mjs
import { describe, it, expect } from "vitest";
import {
  SOCIAL_STEP, socialStepInput, socialAttackRolledFields, socialDefendPromptFields, socialResolvePromptFields,
  socialUndoRecord, socialResultFields, socialNoticeFields,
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
  it("has the two step keys and is frozen", () => {
    expect(SOCIAL_STEP).toEqual({ DEFEND: "social.defend", RESOLVE: "social.resolve" });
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

describe("socialUndoRecord", () => {
  it("maps the ledger fields", () => {
    expect(socialUndoRecord(record)).toEqual({
      actorId: "d1", defenderId: "d1", attackerId: "a1", resolution: null,
      defenderMoteSpend: { peripheral: 2 }, attackerExcMoteCost: 4, attackerMoteType: "personal",
      appliedInfluenceEffectIds: ["e1"],
      defenderPermWpDelta: null, brokenInThisAttack: false, brokenFromMotivation: null,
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
