import { describe, it, expect } from "vitest";
import fs from "node:fs";

const src = fs.readFileSync("module/documents/item.mjs", "utf8");

describe("Infinite Mastery asks only once", () => {
  it("skips the variable mote prompt for infiniteMastery charms", () => {
    expect(src).toContain('const isInfiniteMastery = sys.excellency === "infiniteMastery";');
    expect(src).toContain("costParsed?.moteVar && !isInfiniteMastery");
    expect(src).toContain("skipMoteVar: isInfiniteMastery");
    expect(src).toMatch(/if \(!moteVar \|\| skipMoteVar\) return/);
  });
});
