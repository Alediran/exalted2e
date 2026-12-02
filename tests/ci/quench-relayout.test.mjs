// tests/ci/quench-relayout.test.mjs
// Vitest. Unit tests for the pure functions of tools/ci/quench-relayout.mjs (inline fixtures).
import { describe, it, expect } from "vitest";
import {
  buildMoveMap, rewriteSpecifiers, replaceBatchIds, updateTagAreas, regenerateIndex, detectEol,
} from "../../tools/ci/quench-relayout.mjs";

describe("buildMoveMap", () => {
  it("keeps only files whose place changes and skips the split source", () => {
    const map = buildMoveMap([
      { from: "a/x.mjs", to: "a/y.mjs" },
      { from: "a/same.mjs", to: "a/same.mjs" },
      { from: "m/big.mjs", to: "m/part.mjs" },
    ], new Set(["m/big.mjs"]));
    expect([...map]).toEqual([["a/x.mjs", "a/y.mjs"]]);
  });
  it("refuses duplicate sources and targets", () => {
    expect(() => buildMoveMap([{ from: "a", to: "b" }, { from: "a", to: "c" }])).toThrow(/duplicate source/);
    expect(() => buildMoveMap([{ from: "a", to: "c" }, { from: "b", to: "c" }])).toThrow(/duplicate target/);
  });
});

describe("rewriteSpecifiers", () => {
  const exists = p => ["tests/quench/_helpers/wait.mjs", "module/x.mjs", "tests/quench/splat/anima.mjs"].includes(p);
  const moveMap = new Map([["tests/quench/splat/anima.mjs", "tests/quench/splat/terrestrial/anima.mjs"]]);

  it("deepens helper and module imports of a file that moves down one folder", () => {
    const text = [
      'import { w } from "../_helpers/wait.mjs";',
      'export { m } from "../../../module/x.mjs";',
      'const d = await import("../../../module/x.mjs");',
      'import "../_helpers/wait.mjs";',
    ].join("\n");
    const r = rewriteSpecifiers(text, {
      oldPath: "tests/quench/splat/dbt.mjs", newPath: "tests/quench/splat/lunar/dbt.mjs", moveMap, exists,
    });
    expect(r.count).toBe(4);
    expect(r.text).toContain('from "../../_helpers/wait.mjs"');
    expect(r.text).toContain('from "../../../../module/x.mjs"');
    expect(r.text).toContain('import("../../../../module/x.mjs")');
    expect(r.text).toContain('import "../../_helpers/wait.mjs"');
  });

  it("points an importer of a moved file at the new place", () => {
    const text = 'import { a } from "./splat/anima.mjs";';
    const r = rewriteSpecifiers(text, { oldPath: "tests/quench/index.mjs", newPath: "tests/quench/index.mjs", moveMap, exists });
    expect(r.text).toBe('import { a } from "./splat/terrestrial/anima.mjs";');
    expect(r.count).toBe(1);
  });

  it("leaves absolute paths, packages and unresolved specifiers alone, and keeps CRLF", () => {
    const text = 'import "/systems/exalted2e/module/x.mjs";\r\nimport v from "vitest";\r\nimport z from "./nothing.mjs";\r\n';
    const r = rewriteSpecifiers(text, { oldPath: "tests/quench/a.mjs", newPath: "tests/quench/b/a.mjs", moveMap, exists });
    expect(r.count).toBe(0);
    expect(r.text).toBe(text);
  });
});

describe("replaceBatchIds", () => {
  it("replaces whole ids only", () => {
    const map = new Map([["exalted2e.knockback.smoke", "exalted2e.combat.knockback-smoke"], ["exalted2e.clinch", "exalted2e.combat.clinch"]]);
    const r = replaceBatchIds('x ?? "exalted2e.knockback.smoke"; exalted2e.clinch.more exalted2e.clinch', map);
    expect(r.text).toBe('x ?? "exalted2e.combat.knockback-smoke"; exalted2e.clinch.more exalted2e.combat.clinch');
    expect(r.count).toBe(2);
  });
});

describe("updateTagAreas", () => {
  const text = [
    'export const TAG_AREAS = {',
    '  "A-ONE": { folder: "splat", file: "dbt.mjs", meaning: "m" },',
    '  "MASS-COMBAT": { folder: "mass", file: "mass-combat.mjs", meaning: "m" },',
    '};',
  ].join("\n");
  it("rewrites folder and file and skips kept codes", () => {
    const r = updateTagAreas(text, [
      { code: "A-ONE", folder: "splat/lunar", file: "dbt.mjs" },
      { code: "MASS-COMBAT", folder: "mass", file: "unit-attacks.mjs" },
    ], new Set(["MASS-COMBAT"]));
    expect(r.text).toContain('"A-ONE": { folder: "splat/lunar", file: "dbt.mjs", meaning: "m" }');
    expect(r.text).toContain('file: "mass-combat.mjs"');
    expect(r.count).toBe(1);
  });
  it("fails on an unknown code", () => {
    expect(() => updateTagAreas(text, [{ code: "NOPE", folder: "x", file: "y.mjs" }])).toThrow(/NOPE/);
  });
});

describe("regenerateIndex", () => {
  const index = [
    "import { w } from \"./_helpers/w.mjs\";",
    "",
    "// ── charms ──────────────",
    'import { registerB } from "./charms/new-b.mjs";',
    'import { registerA } from "./charms/a.mjs";',
    "",
    "// ── mass ────────────────",
    'import { registerBig, registerBig2 } from "./mass/mass-combat.mjs";',
    "",
    "// ── splat ───────────────",
    'import { registerLunar } from "./splat/lunar/tell.mjs";',
    "",
    "// NOTE: end of imports",
    "Hooks.once(\"quenchReady\", async quench => {",
    '  registerBatch("exalted2e.b",   registerB,   { displayName: "B" });',
    '  registerBatch("exalted2e.a", registerA, { displayName: "A" });',
    '  registerBatch("exalted2e.big", registerBig, { displayName: "Big" });',
    '  registerBatch("exalted2e.big2", registerBig2, { displayName: "Big 2" });',
    '  registerBatch("exalted2e.lunar-tell", registerLunar, { displayName: "Lunar" });',
    "});",
  ].join("\n");
  const batches = [
    { oldId: "exalted2e.b", newId: "exalted2e.charms.b", displayName: "Charms › B", registerFn: "registerB" },
    { oldId: "exalted2e.a", newId: "exalted2e.charms.a", displayName: "Charms › A", registerFn: "registerA" },
    { oldId: "exalted2e.big", newId: "exalted2e.mass.x", displayName: "X", registerFn: "registerBig" },
    { oldId: "exalted2e.big2", newId: "exalted2e.mass.y", displayName: "Y", registerFn: "registerBig2" },
    { oldId: "exalted2e.lunar-tell", newId: "exalted2e.splat.lunar.tell", displayName: "Splat › Lunar › Tell", registerFn: "registerLunar" },
  ];
  const opts = {
    batches,
    keepOldIds: new Set(["exalted2e.big", "exalted2e.big2"]),
    keepImportFiles: new Set(["tests/quench/mass/mass-combat.mjs"]),
  };

  it("sorts imports under folder headers, renames batches in the same order and keeps mass lines", () => {
    const r = regenerateIndex(index, opts);
    const lines = r.text.split("\n");
    expect(lines.indexOf('import { registerA } from "./charms/a.mjs";')).toBeLessThan(lines.indexOf('import { registerB } from "./charms/new-b.mjs";'));
    expect(lines.some(l => l.startsWith("// ── splat/lunar "))).toBe(true);
    expect(r.text).toContain('import { registerBig, registerBig2 } from "./mass/mass-combat.mjs";');
    const ids = lines.filter(l => l.includes("registerBatch(")).map(l => /registerBatch\("([^"]+)"/.exec(l)[1]);
    expect(ids).toEqual(["exalted2e.charms.b", "exalted2e.charms.a", "exalted2e.big", "exalted2e.big2", "exalted2e.splat.lunar.tell"]);
    expect(r.text).toContain('{ displayName: "Splat › Lunar › Tell" }');
    expect(r.text).toContain('// NOTE: end of imports');
    expect(r.importLines).toBe(4);
  });

  it("fails when a manifest batch is missing from the index", () => {
    expect(() => regenerateIndex(index, { ...opts, batches: [...batches, { oldId: "exalted2e.zzz", newId: "n", displayName: "n", registerFn: "f" }] })).toThrow(/zzz/);
  });

  it("keeps CRLF line endings", () => {
    const crlf = index.replace(/\n/g, "\r\n");
    const r = regenerateIndex(crlf, opts);
    expect(detectEol(r.text)).toBe("\r\n");
    expect(r.text.includes("\r\n\n")).toBe(false);
  });
});
