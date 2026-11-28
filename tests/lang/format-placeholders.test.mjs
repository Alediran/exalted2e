// tests/lang/format-placeholders.test.mjs
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/** Flatten nested lang JSON into [ ["EX2E.Key", "value"], … ]. */
function flatten(obj, prefix = "") {
  return Object.entries(obj).flatMap(([k, v]) =>
    v && typeof v === "object" ? flatten(v, `${prefix}${k}.`) : [[`${prefix}${k}`, String(v)]]);
}

describe("lang placeholders", () => {
  for (const file of ["lang/en.json", "lang/es.json"]) {
    it(`${file}: no value uses {{double-brace}} placeholders (game.i18n.format needs {single})`, () => {
      const entries = flatten(JSON.parse(fs.readFileSync(path.join(ROOT, file), "utf8")));
      const bad = entries.filter(([, v]) => /\{\{/.test(v)).map(([k]) => k);
      expect(bad).toEqual([]);
    });
  }

  it("HazardDamageMsg carries actor, hits, type and hazard placeholders in both languages", () => {
    for (const file of ["lang/en.json", "lang/es.json"]) {
      const msg = JSON.parse(fs.readFileSync(path.join(ROOT, file), "utf8")).EX2E.HazardDamageMsg;
      for (const p of ["{actor}", "{hits}", "{type}", "{hazard}"]) expect(msg, `${file} ${p}`).toContain(p);
    }
  });
});
