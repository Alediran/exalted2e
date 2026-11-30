// tests/data/region-behaviors/hazard-damage-this.test.mjs
// Foundry calls RegionBehaviorType static event handlers with the system model
// as `this` (RegionBehavior#_handleRegionEvent). Fields live on `this`, not
// `this.system`.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const src = fs.readFileSync(path.join(ROOT, "module/data/region-behaviors/hazard-damage.mjs"), "utf8");

describe("hazard-damage handlers read fields from the system model", () => {
  it("never reads this.system", () => {
    expect(src).not.toMatch(/this\.system\b/);
  });
  it("reads its schema fields from this", () => {
    for (const f of ["damageOnEntry", "isSupernatural", "resistDifficulty", "damagePool", "traumaType"]) {
      expect(src, f).toContain(`this.${f}`);
    }
  });
});
