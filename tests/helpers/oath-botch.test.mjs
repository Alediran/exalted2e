// tests/helpers/oath-botch.test.mjs
import { describe, it, expect } from "vitest";
import { isOathBotchEligible } from "../../module/helpers/oath-botch.mjs";

describe("isOathBotchEligible", () => {
  it("is true for a roll message", () => {
    expect(isOathBotchEligible({ isRoll: true, flags: {} })).toBe(true);
  });
  it("is false for a message with no roll (plain text, item card)", () => {
    expect(isOathBotchEligible({ isRoll: false, flags: {} })).toBe(false);
  });
  it("is false for the oath-botch curse card itself", () => {
    expect(isOathBotchEligible({ isRoll: true, flags: { exalted2e: { oathBotchApplied: { actorId: "a" } } } })).toBe(false);
  });
  it("is false for a missing message", () => {
    expect(isOathBotchEligible(null)).toBe(false);
  });
});
