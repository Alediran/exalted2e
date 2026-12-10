// tests/live/limit-builders.test.mjs
// Limit Break and Act of Villainy prompt and toast builders (Phase 12).
import { describe, it, expect } from "vitest";
import {
  LIMIT_STEP, limitBreakPromptFields, limitBreakResultFields,
  villainyPromptFields, villainyResultFields, limitNoticeFields,
} from "../../module/live/builders.mjs";

const t = (key, data) => (data ? `${key}|${JSON.stringify(data)}` : key);
const ctx = { flowId: "f1", audience: ["a", "b"], t };

describe("limit break prompt", () => {
  const data = { actorId: "a1", actorName: "Ana", virtueFlawId: "v1", virtueName: "Cruelty", localizedVirtue: "Compassion", virtueRating: 3 };
  it("offers Full and Partial and carries the step input", () => {
    const f = limitBreakPromptFields(data, ctx);
    expect(f.family).toBe("status");
    expect(f.type).toBe("limit.break");
    expect(f.audience).toEqual(["a", "b"]);
    expect(f.prompt.step).toBe(LIMIT_STEP.BREAK);
    expect(f.prompt.choices.map(c => c.id)).toEqual(["full", "partial"]);
    expect(f.prompt.choices[0].label).toBe('EX2E.LimitBreakFull|{"value":3}');
    expect(f.payload.stepInput).toEqual({ actorId: "a1", virtueFlawId: "v1", virtueRating: 3 });
    expect(f.display.title).toContain("Ana");
    expect(f.display.lines.join(" ")).toContain("Cruelty");
  });
});

describe("limit break result", () => {
  it("Full names the willpower regained", () => {
    const f = limitBreakResultFields({ actorName: "Ana", choice: "full", willpowerGained: 2 }, ctx);
    expect(f.type).toBe("limit.breakResult");
    expect(f.display.title).toBe('EX2E.LiveLimitBreakFull|{"actor":"Ana","value":2}');
  });
  it("Partial has its own title", () => {
    const f = limitBreakResultFields({ actorName: "Ana", choice: "partial", willpowerGained: 0 }, ctx);
    expect(f.display.title).toBe('EX2E.LiveLimitBreakPartial|{"actor":"Ana"}');
  });
});

describe("act of villainy prompt", () => {
  const data = {
    actorId: "a1", actorName: "Ana", pool: 5, stunt: 1,
    selectedVirtues: [{ key: "valor", label: "EX2E.Valor", value: 3 }, { key: "conviction", label: "EX2E.Conviction", value: 2 }],
  };
  it("offers Roll and Skip and lists the pool", () => {
    const f = villainyPromptFields(data, ctx);
    expect(f.type).toBe("villainy.roll");
    expect(f.prompt.step).toBe(LIMIT_STEP.VILLAINY);
    expect(f.prompt.choices.map(c => c.id)).toEqual(["roll", "skip"]);
    expect(f.payload.stepInput).toEqual({ actorId: "a1", actorName: "Ana", pool: 5, stunt: 1 });
    expect(f.display.lines).toContain("EX2E.Valor: 3");
    expect(f.display.lines).toContain("EX2E.StuntBonus: 1");
    expect(f.display.lines).toContain("EX2E.Pool: 5");
  });
  it("leaves the stunt line out when there is no stunt", () => {
    const f = villainyPromptFields({ ...data, stunt: 0 }, ctx);
    expect(f.display.lines.some(l => l.startsWith("EX2E.StuntBonus"))).toBe(false);
  });
});

describe("act of villainy result", () => {
  it("shows the successes and the new Limit", () => {
    const f = villainyResultFields({ actorName: "Ana", successes: 3, limitBefore: 8, limitAfter: 5 }, ctx);
    expect(f.type).toBe("villainy.result");
    expect(f.display.title).toBe('EX2E.LiveVillainyResult|{"actor":"Ana","successes":3}');
    expect(f.display.lines).toEqual(['EX2E.LiveVillainyLimit|{"before":8,"after":5}']);
    expect(f.payload).toEqual({ successes: 3, limitBefore: 8, limitAfter: 5 });
  });
});

describe("limit notice", () => {
  it("is a plain toast, with data when given", () => {
    expect(limitNoticeFields("EX2E.X", null, ctx).display.title).toBe("EX2E.X");
    expect(limitNoticeFields("EX2E.X", { a: 1 }, ctx).display.title).toBe('EX2E.X|{"a":1}');
    expect(limitNoticeFields("EX2E.X", null, ctx).type).toBe("limit.notice");
  });
});
