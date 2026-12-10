// tests/live/notice-events.test.mjs
// Ephemeral output of notice cards: the builder, and postNotice card vs ephemeral.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { noticeEventFields } from "../../module/live/builders.mjs";
import { postNotice, buildNoticeSpec } from "../../module/helpers/notice-cards.mjs";

const i18n = {
  localize: k => k,
  format: (k, d) => `${k}|${JSON.stringify(d ?? {})}`,
};
const AUD = ["gm", "p1"];

describe("noticeEventFields", () => {
  it("is a system-family event typed notice.<kind> with title, subtitle and icon", () => {
    const spec = buildNoticeSpec("circleRestComplete", {}, i18n);
    const f = noticeEventFields("circleRestComplete", spec, { audience: AUD });
    expect(f).toMatchObject({ family: "system", type: "notice.circleRestComplete", audience: AUD });
    expect(f.display.title).toBe("EX2E.NoticeCircle");
    expect(f.display.lines).toEqual(["EX2E.CircleRestComplete"]);
    expect(f.display.icon).toBe("fa-solid fa-campground");
    expect(f.payload).toMatchObject({ kind: "circleRestComplete", gm: false, state: null });
  });
  it("adds the banner text as a second line and keeps its state", () => {
    const spec = buildNoticeSpec("illusionHolds", {}, i18n);
    const f = noticeEventFields("illusionHolds", spec, { audience: AUD });
    expect(f.display.lines).toEqual(["EX2E.IllusionHolds", "EX2E.NoticeIllusionHolds"]);
    expect(f.payload.state).toBe("failure");
  });
  it("marks GM kinds in the payload", () => {
    const spec = buildNoticeSpec("patternBite", {}, i18n);
    expect(noticeEventFields("patternBite", spec, { audience: ["gm"] }).payload.gm).toBe(true);
  });
});

describe("postNotice output path", () => {
  const create = vi.fn(async d => ({ id: "m1", ...d }));
  const emit = vi.fn(async () => {});
  const users = [
    { id: "gm", isGM: true, active: true },
    { id: "p1", isGM: false, active: true },
    { id: "p2", isGM: false, active: true },
  ];
  const setup = enabled => {
    globalThis.ChatMessage = { create, getSpeaker: () => ({ alias: "A" }) };
    globalThis.game = {
      i18n, user: { id: "p1", isGM: false }, users: { contents: users },
      exalted2e: { live: {
        isEnabled: () => enabled, emit,
        audienceAll: () => ["gm", "p1", "p2"], audienceGMs: () => ["gm"],
      } },
    };
  };
  beforeEach(() => { create.mockClear(); emit.mockClear(); });
  afterEach(() => { delete globalThis.game; delete globalThis.ChatMessage; });

  it("setting off: posts the card and returns the message", async () => {
    setup(false);
    const out = await postNotice("circleRestComplete", {});
    expect(emit).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledTimes(1);
    expect(out.id).toBe("m1");
  });
  it("setting on: emits an event for everyone, creates no ChatMessage, returns null", async () => {
    setup(true);
    const out = await postNotice("circleRestComplete", {});
    expect(out).toBeNull();
    expect(create).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledTimes(1);
    const f = emit.mock.calls[0][0];
    expect(f.type).toBe("notice.circleRestComplete");
    expect([...f.audience].sort()).toEqual(["gm", "p1", "p2"]);
  });
  it("setting on: a gm kind reaches GMs only", async () => {
    setup(true);
    await postNotice("patternBite", {});
    expect(emit.mock.calls[0][0].audience).toEqual(["gm"]);
  });
  it("setting on: a whisper reaches GMs, the whisper ids and the sender", async () => {
    setup(true);
    await postNotice("circleRestComplete", {}, { whisper: ["p2"] });
    expect([...emit.mock.calls[0][0].audience].sort()).toEqual(["gm", "p1", "p2"]);
  });
  it("posts nothing when the kind has no text (0 hazard hits), on or off", async () => {
    for (const on of [false, true]) {
      setup(on);
      const out = await postNotice("hazardDamage", { actor: "A", hits: 0, traumaType: "lethal", hazard: "H" });
      expect(out).toBeNull();
    }
    expect(create).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
  it("falls back to the card when emit fails", async () => {
    setup(true);
    emit.mockRejectedValueOnce(new Error("boom"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const out = await postNotice("circleRestComplete", {});
    spy.mockRestore();
    expect(create).toHaveBeenCalledTimes(1);
    expect(out.id).toBe("m1");
  });
});
