import { describe, it, expect } from "vitest";
import { playerAward, computeAwards, readAwardForm, describeAwards } from "../../module/helpers/xp-award.mjs";

describe("playerAward", () => {
  it("gives the basic award to a present player", () => {
    expect(playerAward({ present: true }, { basic: 4 })).toBe(4);
    expect(playerAward({ present: true }, { basic: 2 })).toBe(2);
    expect(playerAward({ present: true }, { basic: 6 })).toBe(6);
  });
  it("gives nothing to an absent player", () => {
    expect(playerAward({ present: false, bonus: true, stunt: true }, { basic: 4, story: true })).toBe(0);
  });
  it("adds bonus, stunt, story and extra", () => {
    expect(playerAward({ present: true, bonus: true, stunt: true }, { basic: 4, story: true, extra: 3 })).toBe(4 + 1 + 1 + 5 + 3);
  });
  it("falls back to 4 for an invalid basic value and clamps extra", () => {
    expect(playerAward({ present: true }, { basic: 5 })).toBe(4);
    expect(playerAward({ present: true }, { basic: 0, extra: -3 })).toBe(0);
    expect(playerAward({ present: true }, { basic: 0, extra: 500 })).toBe(99);
  });
});

describe("computeAwards / describeAwards", () => {
  it("skips players who get 0 and keeps per-player amounts", () => {
    const rows = [
      { id: "a", present: true, bonus: true },
      { id: "b", present: true },
      { id: "c", present: false },
    ];
    const awards = computeAwards(rows, { basic: 4 });
    expect(awards).toEqual([{ id: "a", xp: 5 }, { id: "b", xp: 4 }]);
    expect(describeAwards(awards, id => id.toUpperCase())).toBe("A +5, B +4");
  });
});

describe("readAwardForm", () => {
  it("reads group values, rows and a trimmed note", () => {
    const rowEl = (id, flags) => ({
      dataset: { awardRow: id },
      querySelector: sel => ({ checked: !!flags[sel.match(/"(\w+)"/)[1]] }),
    });
    const vals = { '[name="basic"]': { value: "6" }, '[name="story"]': { checked: true },
      '[name="extra"]': { value: "2" }, '[name="note"]': { value: "  hi " } };
    const root = {
      querySelector: sel => vals[sel] ?? null,
      querySelectorAll: () => [rowEl("a", { present: true, bonus: true }), rowEl("b", {})],
    };
    expect(readAwardForm(root)).toEqual({
      group: { basic: 6, story: true, extra: 2 },
      rows: [{ id: "a", present: true, bonus: true, stunt: false }, { id: "b", present: false, bonus: false, stunt: false }],
      note: "hi",
    });
  });
});
