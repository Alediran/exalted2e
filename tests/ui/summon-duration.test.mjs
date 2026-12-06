// tests/ui/summon-duration.test.mjs
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ghostBindingTerm, formatBindingDuration } from "../../module/ui/summon-duration.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const LANG = {
  en: JSON.parse(fs.readFileSync(path.join(ROOT, "lang/en.json"), "utf8")),
  es: JSON.parse(fs.readFileSync(path.join(ROOT, "lang/es.json"), "utf8")),
};
const i18n = { format: (key, data) => `${key}|${data.count}` };

describe("ghostBindingTerm", () => {
  it("is casterWp x essence weeks, at least 1", () => {
    expect(ghostBindingTerm({ casterWp: 3, essence: 2 })).toEqual({ unit: "week", count: 6 });
    expect(ghostBindingTerm({ casterWp: 0, essence: 2 })).toEqual({ unit: "week", count: 1 });
  });
});

describe("formatBindingDuration", () => {
  it("uses the singular key for 1 and the plural key otherwise", () => {
    expect(formatBindingDuration({ unit: "week",  count: 1 }, i18n)).toBe("EX2E.SummonDurationWeek|1");
    expect(formatBindingDuration({ unit: "week",  count: 6 }, i18n)).toBe("EX2E.SummonDurationWeeks|6");
    expect(formatBindingDuration({ unit: "month", count: 2 }, i18n)).toBe("EX2E.SummonDurationMonths|2");
    expect(formatBindingDuration({ unit: "year",  count: 1 }, i18n)).toBe("EX2E.SummonDurationYear|1");
  });
  it("returns null for no term or an unknown unit", () => {
    expect(formatBindingDuration(null, i18n)).toBeNull();
    expect(formatBindingDuration({ unit: "decade", count: 2 }, i18n)).toBeNull();
  });
});

describe("summon duration lang keys", () => {
  const KEYS = ["SummonDurationWeek", "SummonDurationWeeks", "SummonDurationMonth",
                "SummonDurationMonths", "SummonDurationYear", "SummonDurationYears"];
  for (const k of KEYS) {
    it(`EX2E.${k} exists in en and es with a {count} placeholder, and es is translated`, () => {
      expect(LANG.en.EX2E[k]).toContain("{count}");
      expect(LANG.es.EX2E[k]).toContain("{count}");
      expect(LANG.es.EX2E[k]).not.toBe(LANG.en.EX2E[k]);
    });
  }
});
