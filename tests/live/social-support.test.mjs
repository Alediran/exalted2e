// tests/live/social-support.test.mjs
import { describe, it, expect, afterEach } from "vitest";
import { ephemeralSocialSupport, setSocialEphemeralReady, isSocialEphemeralReady } from "../../module/live/social-support.mjs";

const ok = { hasTarget: true, defenderResponders: 1 };

afterEach(() => setSocialEphemeralReady(true));

describe("ephemeralSocialSupport", () => {
  it("is supported for a build intent with a target and a responder", () => {
    expect(ephemeralSocialSupport({ intent: "build" }, ok)).toEqual({ supported: true, reasons: [] });
  });
  it("is ready by default", () => {
    expect(isSocialEphemeralReady()).toBe(true);
  });
  it("rejects break-motivation", () => {
    expect(ephemeralSocialSupport({ intent: "break-motivation" }, ok).reasons).toEqual(["break-motivation"]);
  });
  it("rejects Illusion keyword", () => {
    const r = ephemeralSocialSupport({ intent: "build", attackerCharmKeywords: ["Mirror", "Illusion"] }, ok);
    expect(r).toEqual({ supported: false, reasons: ["illusion"] });
  });
  it("rejects no target", () => {
    expect(ephemeralSocialSupport({ intent: "erode" }, { hasTarget: false, defenderResponders: 1 }).reasons).toEqual(["no-target"]);
  });
  it("rejects zero responders", () => {
    expect(ephemeralSocialSupport({ intent: "erode" }, { hasTarget: true, defenderResponders: 0 }).reasons).toEqual(["no-responder"]);
  });
  it("rejects when the kill switch is off", () => {
    setSocialEphemeralReady(false);
    expect(ephemeralSocialSupport({ intent: "build" }, ok).reasons).toEqual(["not-ready"]);
  });
  it("returns all reasons in order", () => {
    setSocialEphemeralReady(false);
    const r = ephemeralSocialSupport(
      { intent: "break-motivation", attackerCharmKeywords: ["Illusion"] }, { hasTarget: false, defenderResponders: 0 });
    expect(r.supported).toBe(false);
    expect(r.reasons).toEqual(["not-ready", "break-motivation", "illusion", "no-target", "no-responder"]);
  });
});
