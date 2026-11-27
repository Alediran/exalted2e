import { describe, it, expect } from "vitest";
import { findBackgroundRating } from "../../module/helpers/background-rating.mjs";

const bg = (backgroundType, value) => ({ type: "background", system: { backgroundType, value } });

describe("findBackgroundRating", () => {
  it("returns the rating of the matching Background", () => {
    expect(findBackgroundRating([bg("allies", 2), bg("whispers", 3)], "whispers")).toBe(3);
  });
  it("returns 0 when no matching Background exists", () => {
    expect(findBackgroundRating([bg("allies", 2)], "whispers")).toBe(0);
    expect(findBackgroundRating([], "whispers")).toBe(0);
    expect(findBackgroundRating(undefined, "whispers")).toBe(0);
  });
  it("ignores non-background items with the same system.backgroundType", () => {
    expect(findBackgroundRating([{ type: "meritflaw", system: { backgroundType: "whispers", value: 4 } }], "whispers")).toBe(0);
  });
  it("clamps to 0..max and treats junk as 0", () => {
    expect(findBackgroundRating([bg("whispers", 9)], "whispers")).toBe(5);
    expect(findBackgroundRating([bg("whispers", -1)], "whispers")).toBe(0);
    expect(findBackgroundRating([bg("whispers", "x")], "whispers")).toBe(0);
    expect(findBackgroundRating([bg("whispers", 9)], "whispers", 10)).toBe(9);
  });
  it("uses the first matching Background", () => {
    expect(findBackgroundRating([bg("whispers", 1), bg("whispers", 4)], "whispers")).toBe(1);
  });
});
