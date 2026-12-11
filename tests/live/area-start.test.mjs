// tests/live/area-start.test.mjs
import { describe, it, expect } from "vitest";
import { ephemeralAreaSupport } from "../../module/live/area-start.mjs";

describe("ephemeralAreaSupport", () => {
  it("is supported with a target and a responder", () => {
    expect(ephemeralAreaSupport({ targetCount: 2, responderCount: 1 })).toEqual({ supported: true, reasons: [] });
  });
  it("falls back without targets", () => {
    expect(ephemeralAreaSupport({ targetCount: 0, responderCount: 0 })).toEqual({ supported: false, reasons: ["no-targets", "no-responder"] });
  });
  it("falls back when no target has a responder", () => {
    expect(ephemeralAreaSupport({ targetCount: 2, responderCount: 0 })).toEqual({ supported: false, reasons: ["no-responder"] });
  });
});
