// tests/lang/es-unit-action-translated.test.mjs
// The unit-action card keys (templates/chat/unit-action-result.hbs) must have a
// real Spanish value, not the English one.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = f => JSON.parse(fs.readFileSync(path.join(ROOT, f), "utf8"));
const en = read("lang/en.json");
const es = read("lang/es.json");

export const UNIT_ACTION_KEYS = [
  "ActionDisengage", "ActionSplitUnit", "ActionMergeUnits",
  "NewUnitMagnitude", "ResultingMagnitude",
  "ChargeSuccess", "ChargeFail",
  "DisengageSuccess", "DisengageFailed",
  "SplitSuccess", "SplitHesitates",
  "MergeSuccess", "MergeFail",
  // Same es.json block, used by the unit action dialog.
  "AttackedSinceLastAction",
];

describe("es.json translates the unit-action keys", () => {
  for (const k of UNIT_ACTION_KEYS) {
    it(`EX2E.${k} differs from en.json`, () => {
      expect(typeof en.EX2E[k]).toBe("string");
      expect(typeof es.EX2E[k]).toBe("string");
      expect(es.EX2E[k]).not.toBe(en.EX2E[k]);
    });
  }
});
