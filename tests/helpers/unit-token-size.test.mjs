import { describe, it, expect } from "vitest";
import { unitTokenSize, unitTokenUpdate } from "../../module/helpers/unit-token-size.mjs";

describe("unitTokenSize", () => {
  it("a routed unit is a small 1x1 token", () => {
    expect(unitTokenSize(0)).toEqual({ size: 1, scale: 0.5 });
  });
  it("grid size steps up every three Magnitude", () => {
    expect([1, 3, 4, 6, 7, 9, 10].map(m => unitTokenSize(m).size)).toEqual([1, 1, 2, 2, 3, 3, 4]);
  });
  it("the image grows inside a step", () => {
    expect(unitTokenSize(1).scale).toBe(0.7);
    expect(unitTokenSize(2).scale).toBe(0.85);
    expect(unitTokenSize(3).scale).toBe(1);
    expect(unitTokenSize(4).scale).toBe(0.7);
  });
  it("caps at the largest size at full scale", () => {
    expect(unitTokenSize(40)).toEqual({ size: 4, scale: 1 });
  });
  it("handles bad input", () => {
    expect(unitTokenSize(undefined).size).toBe(1);
    expect(unitTokenSize(-5).scale).toBe(0.5);
  });
  it("builds the token update", () => {
    expect(unitTokenUpdate(5)).toEqual({ width: 2, height: 2, "texture.scaleX": 0.85, "texture.scaleY": 0.85 });
  });
});
