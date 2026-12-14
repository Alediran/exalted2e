import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const MODULE_DIR = path.resolve(__dirname, "../../module");
const ALLOWED = path.join("module", "apps", "ex2e-dialog.mjs");

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : p.endsWith(".mjs") ? [p] : [];
  });
}

/** Drop block and line comments (good enough for a call-site scan). */
function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

describe("inline DialogV2.confirm guard", () => {
  it("only module/apps/ex2e-dialog.mjs may call DialogV2.confirm (use ex2eConfirm)", () => {
    const offenders = [];
    for (const file of walk(MODULE_DIR)) {
      const rel = path.relative(path.resolve(MODULE_DIR, ".."), file);
      if (rel === ALLOWED) continue;
      if (/DialogV2\.confirm\s*\(/.test(stripComments(fs.readFileSync(file, "utf8")))) offenders.push(rel);
    }
    expect(offenders).toEqual([]);
  });

  it("comment stripping ignores commented-out calls", () => {
    expect(/DialogV2\.confirm\s*\(/.test(stripComments("// DialogV2.confirm({})\n/* DialogV2.confirm( */"))).toBe(false);
    expect(/DialogV2\.confirm\s*\(/.test(stripComments("await DialogV2.confirm({})"))).toBe(true);
  });
});
