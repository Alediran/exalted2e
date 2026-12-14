import { describe, it, expect } from "vitest";
import { familiesOf, filterEntries, resolveFilter } from "../../module/live/log-filter.mjs";

const e = (id, family) => ({ id, family });
const entries = [e(1, "attack"), e(2, "roll"), e(3, "attack"), e(4, "status")];

describe("log-filter", () => {
  it("familiesOf returns unique families in first-seen order", () => {
    expect(familiesOf(entries)).toEqual(["attack", "roll", "status"]);
    expect(familiesOf([])).toEqual([]);
  });
  it("familiesOf skips entries without a family", () => {
    expect(familiesOf([e(1, undefined), e(2, "roll")])).toEqual(["roll"]);
  });
  it("filterEntries returns all for 'all' or falsy", () => {
    expect(filterEntries(entries, "all")).toHaveLength(4);
    expect(filterEntries(entries, "")).toHaveLength(4);
    expect(filterEntries(entries, undefined)).toHaveLength(4);
  });
  it("filterEntries keeps only the family", () => {
    expect(filterEntries(entries, "attack").map(x => x.id)).toEqual([1, 3]);
  });
  it("resolveFilter falls back to all when the family is absent", () => {
    expect(resolveFilter(entries, "roll")).toBe("roll");
    expect(resolveFilter(entries, "gm")).toBe("all");
    expect(resolveFilter([], "roll")).toBe("all");
    expect(resolveFilter(entries, "all")).toBe("all");
    expect(resolveFilter(entries, undefined)).toBe("all");
  });
});
