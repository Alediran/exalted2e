import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "../../module");
const HELPER = path.join("apps", "ex2e-dialog.mjs");

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith(".mjs")) out.push(p);
  }
  return out;
}

describe("inline prompts use the kit helpers", () => {
  it("no raw DialogV2.prompt( or DialogV2.wait( outside the helper", () => {
    const bad = [];
    for (const f of walk(ROOT)) {
      if (f.endsWith(HELPER)) continue;
      const src = fs.readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
      if (/DialogV2\s*\.\s*(prompt|wait)\s*\(/.test(src)) bad.push(path.relative(ROOT, f));
    }
    expect(bad).toEqual([]);
  });
});
