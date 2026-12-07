import { describe, it, expect } from "vitest";
import { resolveAudience, isInAudience } from "../../module/live/audience.mjs";

const users = [
  { id: "gm", isGM: true,  active: true },
  { id: "p1", isGM: false, active: true },
  { id: "p2", isGM: false, active: true },
  { id: "p3", isGM: false, active: false },
];

describe("resolveAudience", () => {
  it("returns owners plus GMs", () => {
    expect(resolveAudience(users, u => u.id === "p1").sort()).toEqual(["gm", "p1"]);
  });
  it("skips inactive users by default", () => {
    expect(resolveAudience(users, u => u.id === "p3")).toEqual(["gm"]);
  });
  it("can include inactive users", () => {
    expect(resolveAudience(users, u => u.id === "p3", { activeOnly: false }).sort()).toEqual(["gm", "p3"]);
  });
  it("can leave GMs out", () => {
    expect(resolveAudience(users, u => u.id === "p2", { includeGMs: false })).toEqual(["p2"]);
  });
  it("handles missing input", () => {
    expect(resolveAudience(undefined, () => true)).toEqual([]);
  });
});

describe("isInAudience", () => {
  it("checks the event audience", () => {
    expect(isInAudience({ audience: ["a"] }, "a")).toBe(true);
    expect(isInAudience({ audience: ["a"] }, "b")).toBe(false);
  });
});
