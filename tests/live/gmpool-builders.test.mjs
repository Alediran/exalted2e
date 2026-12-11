// tests/live/gmpool-builders.test.mjs
import { describe, it, expect } from "vitest";
import {
  GMPOOL_STEP, gmPoolPromptFields, gmPoolBoardFields, gmPoolSummaryFields, gmPoolNoticeFields, gmPoolRejectedFields,
} from "../../module/live/gmpool-builders.mjs";

const t = (key, data) => (data ? `${key}|${JSON.stringify(data)}` : key);
const ctx = { flowId: "f1", audience: ["u2"], t };
const d = { description: "Climb", traits: ["strength", "athletics"], traitList: "Strength + Athletics", difficulty: 3 };

describe("gmPoolPromptFields", () => {
  it("is a roll prompt with one roll choice, the step key and the traits in stepInput", () => {
    const f = gmPoolPromptFields({ ...d, actorIds: ["a1"], rolls: [] }, ctx);
    expect(f).toMatchObject({ flowId: "f1", family: "roll", type: "gmpool.roll", audience: ["u2"] });
    expect(f.prompt.step).toBe(GMPOOL_STEP.ROLL);
    expect(f.prompt.choices.map(c => c.id)).toEqual(["roll"]);
    expect(f.prompt.header).toContain("Climb");
    expect(f.display.lines.join(" ")).toContain("Strength + Athletics");
    expect(f.display.lines.join(" ")).toContain("3");
    expect(f.payload.stepInput).toEqual({ description: "Climb", traits: ["strength", "athletics"], actorIds: ["a1"], rolls: [] });
  });
});

describe("gmPoolBoardFields", () => {
  const rolls = [
    { actorId: "a1", actorName: "Ana", successes: 4, pass: true },
    { actorId: "a2", actorName: "Bo", successes: 1, pass: false },
  ];
  it("creates the board: family roll, type gmpool.board, no boardId, one line per row", () => {
    const f = gmPoolBoardFields({ ...d, rolls }, ctx);
    expect(f).toMatchObject({ family: "roll", type: "gmpool.board", audience: ["u2"] });
    expect(f.display.lines).toHaveLength(2);
    expect(f.display.lines[0]).toContain("LiveGmPoolRowPass");
    expect(f.display.lines[0]).toContain("Ana");
    expect(f.display.lines[1]).toContain("LiveGmPoolRowFail");
    expect(f.payload?.boardId).toBeUndefined();
  });
  it("an update carries boardId and the full title and lines", () => {
    const f = gmPoolBoardFields({ ...d, rolls }, { ...ctx, boardId: "ev1" });
    expect(f.payload.boardId).toBe("ev1");
    expect(f.display.title).toContain("Climb");
    expect(f.display.lines).toHaveLength(2);
  });
  it("shows a waiting line before any roll", () => {
    expect(gmPoolBoardFields({ ...d, rolls: [] }, ctx).display.lines).toEqual(["EX2E.LiveGmPoolBoardWaiting"]);
  });
});

describe("gmPoolSummaryFields", () => {
  it("is a normal event with no boardId and the pass count", () => {
    const f = gmPoolSummaryFields({ description: "Climb", passes: 2, rolled: 3, total: 4, difficulty: 3 }, ctx);
    expect(f).toMatchObject({ family: "roll", type: "gmpool.summary" });
    expect(f.payload.boardId).toBeUndefined();
    expect(f.display.lines.join(" ")).toContain("\"passes\":2");
  });
});

describe("gmPoolNoticeFields and gmPoolRejectedFields", () => {
  it("builds a plain notice", () => {
    expect(gmPoolNoticeFields("EX2E.LiveStepFailed", { error: "x" }, ctx)).toMatchObject({ type: "gmpool.notice", family: "roll" });
  });
  it("maps each rejection reason to its own key", () => {
    const key = reason => gmPoolRejectedFields({ name: "Ana", reason }, ctx).display.title;
    expect(key("already-rolled")).toContain("LiveGmPoolReasonAlreadyRolled");
    expect(key("not-listed")).toContain("LiveGmPoolReasonNotListed");
    expect(key("not-owner")).toContain("LiveGmPoolReasonNotOwner");
    expect(key("bad-successes")).toContain("LiveGmPoolReasonBadSuccesses");
    expect(key("whatever")).toContain("LiveGmPoolReasonOther");
  });
});
