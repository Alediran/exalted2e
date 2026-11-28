// tests/styles/unit-action-colors.test.mjs
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseRules } from "../../tools/ci/css-integrity.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const css  = fs.readFileSync(path.join(ROOT, "styles/_actor-unit.css"), "utf8");

// Unit-action chat result parts must use tokens / rgba tints, not hard-coded
// light hex colours (they rendered light text on light boxes in dark mode).
const PARTS = /mc-result-box|mc-action-title|mc-roll-row|formation-tag|hesitation-warning|hesitation-note|mc-fatigue-warning/;

describe("unit-action chat result colours", () => {
  it("no hard-coded hex colour in unit-action result rules (outside light-mode blocks)", () => {
    const offenders = parseRules(css)
      .filter(r => PARTS.test(r.selector) && !r.selector.includes("ex2e-light-mode"))
      .filter(r => /#[0-9a-f]{3,8}\b/i.test(r.body))
      .map(r => r.selector);
    expect(offenders).toEqual([]);
  });
});
