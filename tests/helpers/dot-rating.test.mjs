import { describe, it, expect } from "vitest";
import { resolveNewDotValue, buildBoxRatingHtml } from "../../module/helpers/dot-rating.mjs";

/** Parse buildBoxRatingHtml output into [{cls, value}] per box (no DOM needed). */
function boxes(html) {
  return [...html.matchAll(/<span class="box([^"]*)"(?: data-value="(\d+)")?/g)]
    .map(m => ({ cls: m[1].trim(), value: m[2] === undefined ? null : Number(m[2]) }));
}

describe("buildBoxRatingHtml", () => {
  it("renders `total` boxes with 1-based data-values and no floor by default", () => {
    const b = boxes(buildBoxRatingHtml({ name: "system.limit", value: 2, max: 10, total: 10 }));
    expect(b).toHaveLength(10);
    expect(b.map(x => x.value)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(b.filter(x => x.cls === "filled")).toHaveLength(2);
    expect(b.some(x => x.cls.includes("locked"))).toBe(false);
  });

  it("boxes beyond max render disabled without data-value", () => {
    const b = boxes(buildBoxRatingHtml({ name: "x", value: 1, max: 3, total: 5 }));
    expect(b.slice(3).every(x => x.cls === "disabled" && x.value === null)).toBe(true);
  });

  it("floor=N locks the first N boxes (filled, no data-value)", () => {
    const html = buildBoxRatingHtml({ name: "system.limit", value: 0, max: 10, total: 10, floor: 3, floorTitle: "Permanent Clarity" });
    const b = boxes(html);
    expect(b.slice(0, 3).every(x => x.cls === "filled locked" && x.value === null)).toBe(true);
    expect(html).toContain('title="Permanent Clarity"');
    expect(html).toContain('class="box-rating has-floor"');
  });

  it("boxes after the floor map to value = index - floor and fill from the stored value", () => {
    const b = boxes(buildBoxRatingHtml({ name: "system.limit", value: 2, max: 10, total: 10, floor: 3 }));
    expect(b.slice(3).map(x => x.value)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(b.slice(3, 5).every(x => x.cls === "filled")).toBe(true);   // temp 2 -> boxes 4 and 5
    expect(b[5].cls).toBe("");
  });

  it("clamps the floor to [0, total] and ignores junk", () => {
    expect(boxes(buildBoxRatingHtml({ name: "x", value: 0, max: 10, total: 10, floor: 15 }))
      .every(x => x.cls === "filled locked")).toBe(true);
    expect(boxes(buildBoxRatingHtml({ name: "x", value: 0, max: 10, total: 10, floor: -2 }))
      .some(x => x.cls.includes("locked"))).toBe(false);
    expect(boxes(buildBoxRatingHtml({ name: "x", value: 0, max: 10, total: 10, floor: undefined }))
      .some(x => x.cls.includes("locked"))).toBe(false);
  });

  it("escapes attribute values", () => {
    const html = buildBoxRatingHtml({ name: 'a"b', value: 0, max: 1, floor: 1, floorTitle: '<x>"' });
    expect(html).toContain('data-name="a&quot;b"');
    expect(html).toContain('title="&lt;x>&quot;"');
  });
});

describe("resolveNewDotValue", () => {
  it("clicking pip 1 while current is 1 resets to min", () => {
    expect(resolveNewDotValue(1, 1, 0)).toBe(0);
    expect(resolveNewDotValue(1, 1, 2)).toBe(2);
  });
  it("clicking pip 1 while current is not 1 sets max(min,1)", () => {
    expect(resolveNewDotValue(1, 3, 0)).toBe(1);
  });
  it("clicking a higher pip sets that value, floored at min", () => {
    expect(resolveNewDotValue(4, 2, 0)).toBe(4);
    expect(resolveNewDotValue(2, 5, 3)).toBe(3); // max(3,2)
  });
});
