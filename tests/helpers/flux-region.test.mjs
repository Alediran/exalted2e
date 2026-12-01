// tests/helpers/flux-region.test.mjs
import { describe, it, expect } from "vitest";
import { fluxRegionNeedsManualRemoval } from "../../module/helpers/flux-region.mjs";

describe("fluxRegionNeedsManualRemoval", () => {
  it("leaves a region attached to the deleted token to Foundry's own cascade", () => {
    expect(fluxRegionNeedsManualRemoval({ attachment: { token: "t1" } }, "t1")).toBe(false);
  });
  it("removes a region that is not attached to any token (older data)", () => {
    expect(fluxRegionNeedsManualRemoval({ attachment: { token: null } }, "t1")).toBe(true);
    expect(fluxRegionNeedsManualRemoval({}, "t1")).toBe(true);
  });
  it("removes a region attached to a different token", () => {
    expect(fluxRegionNeedsManualRemoval({ attachment: { token: "t2" } }, "t1")).toBe(true);
  });
  it("does nothing when there is no region", () => {
    expect(fluxRegionNeedsManualRemoval(null, "t1")).toBe(false);
    expect(fluxRegionNeedsManualRemoval(undefined, "t1")).toBe(false);
  });
});
