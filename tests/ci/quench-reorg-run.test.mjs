// tests/ci/quench-reorg-run.test.mjs
// Vitest. The plan and the CLI of tools/ci/quench-reorg.mjs in a temporary folder, and checks of
// the real manifest against the real tree, the registry and the saved batch list.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  toLf, extractBatches, compareBatches, validateManifest, planReorg, run, loadManifest,
  BATCHES_FILE, TAG_MAP_FILE, MOVES_FILE, MANIFEST_FILE, APPLIED_MARKER,
} from "../../tools/ci/quench-reorg.mjs";
import { listQuenchFiles } from "../../tools/ci/quench-tags.mjs";
import { TAG_AREAS } from "../quench/_tags.mjs";
import { src, INDEX, MANIFEST } from "./_quench-reorg-fixtures.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

// ── end to end, in a temporary folder ──────────────────────────────────────

function makeFixtureRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "quench-reorg-"));
  const put = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  };
  const crlf = text => text.replace(/\n/g, "\r\n");
  put("tests/quench/index.mjs", INDEX);
  put("tests/quench/old/a.mjs", crlf(src(
    'import { sweep } from "../_helpers/cleanup.mjs";',
    "",
    "export function registerA(context) {",
    "  const { describe, it, assert } = context;",
    '  describe("[P1-2] A group", () => {',
    '    it("[58] first", async () => { await import("../../../module/m.mjs"); });',
    '    it("second", () => { sweep(); });',
    "  });",
    "}",
    "",
  )));
  put("tests/quench/old/b.mjs", src(
    "export function registerB(context) {",
    "  const { describe, it } = context;",
    '  describe("B", () => { it("[CB-1] b one", () => {}); });',
    "}",
    "export function registerB2(context) {",
    "  const { describe, it } = context;",
    '  describe("B2", () => { it("[CB-2] b two", () => {}); });',
    "}",
    "",
  ).replace('describe("B", () => { it("[CB-1] b one", () => {}); });', 'describe("B", () => {\n    it("[CB-1] b one", () => {});\n  });').replace('describe("B2", () => { it("[CB-2] b two", () => {}); });', 'describe("B2", () => {\n    it("[CB-2] b two", () => {});\n  });'));
  put("tests/quench/old/c.mjs", src(
    "export function registerC(context) {",
    "  const { describe, it } = context;",
    '  describe("C", () => {',
    '    it("[7] c one", () => {});',
    "  });",
    "}",
    "",
  ));
  put(MANIFEST_FILE, JSON.stringify(MANIFEST));
  return root;
}

const read = (root, rel) => fs.readFileSync(path.join(root, rel), "utf8");

describe("run() in a temporary folder", () => {
  const quiet = { log: () => {}, error: () => {} };

  it("dry-run writes nothing", () => {
    const root = makeFixtureRoot();
    expect(run("dry-run", { root, ...quiet })).toBe(0);
    expect(fs.existsSync(path.join(root, "tests/quench/one"))).toBe(false);
    expect(fs.existsSync(path.join(root, TAG_MAP_FILE))).toBe(false);
  });

  it("dry-run says what happens to the batch order", () => {
    const root = makeFixtureRoot();
    const out = [];
    expect(run("dry-run", { root, keepOrder: true, log: m => out.push(m), error: () => {} })).toBe(0);
    expect(out.join("\n")).toMatch(/batch order: KEPT/);
    const out2 = [];
    expect(run("dry-run", { root, log: m => out2.push(m), error: () => {} })).toBe(0);
    expect(out2.join("\n")).toMatch(/batch order: CHANGED/);
  });

  it("snapshot saves the batch list once", () => {
    const root = makeFixtureRoot();
    expect(run("snapshot", { root, ...quiet })).toBe(0);
    const saved = JSON.parse(read(root, BATCHES_FILE));
    expect(saved.batches.map(b => b.id)).toEqual(["t.a", "t.b", "t.b2", "t.c"]);
    expect(run("snapshot", { root, ...quiet })).toBe(1);
  });

  it("apply moves, rewrites and retags, keeps CRLF, and refuses to run twice", () => {
    const root = makeFixtureRoot();
    expect(run("apply", { root, ...quiet })).toBe(0);
    const a = read(root, "tests/quench/one/a.mjs");
    expect(a).toContain('it("[ONE-A-01] first"');
    expect(a).toContain('it("[ONE-A-02] second"');
    expect(a).toContain('describe("A group"');
    expect(a).toContain('import { sweep } from "../_helpers/cleanup.mjs";');
    expect(a.includes("\r\n")).toBe(true);
    expect(a.replace(/\r\n/g, "").includes("\n")).toBe(false);
    expect(read(root, "tests/quench/one/b.mjs")).toContain("[ONE-B-02] b two");
    expect(read(root, "tests/quench/two/c.mjs")).toContain("[TWO-C-01] c one");
    expect(fs.existsSync(path.join(root, "tests/quench/old"))).toBe(false);
    const index = read(root, "tests/quench/index.mjs");
    expect(index).toContain('from "./two/c.mjs"');
    expect(compareBatches(extractBatches(INDEX), extractBatches(index))).toEqual({ missing: [], added: [], sameCount: true });
    const map = read(root, TAG_MAP_FILE);
    expect(map).toContain(APPLIED_MARKER);
    expect(map).toContain("| 58 | tests/quench/old/a.mjs:6 | ONE-A-01 | tests/quench/one/a.mjs:6 |");
    expect(map).toContain("| P1-2 (describe) | tests/quench/old/a.mjs:7 | ONE-A-02 |");
    expect(read(root, MOVES_FILE)).toContain("MOVE   tests/quench/old/a.mjs -> tests/quench/one/a.mjs");
    expect(listQuenchFiles(root).filter(f => !f.endsWith("index.mjs"))).toHaveLength(3);
    const errors = [];
    expect(run("apply", { root, log: () => {}, error: m => errors.push(m) })).toBe(1);
    expect(errors.join("\n")).toMatch(/already ran/);
  });

  it("writes nothing when the plan is not valid", () => {
    const root = makeFixtureRoot();
    fs.rmSync(path.join(root, "tests/quench/old/c.mjs"));
    const errors = [];
    expect(run("apply", { root, log: () => {}, error: m => errors.push(m) })).toBe(1);
    expect(errors.join("\n")).toMatch(/does not exist/);
    expect(fs.existsSync(path.join(root, "tests/quench/one"))).toBe(false);
    expect(read(root, "tests/quench/index.mjs")).toBe(INDEX);
    expect(fs.existsSync(path.join(root, MOVES_FILE))).toBe(false);
  });
});

// ── the real manifest ──────────────────────────────────────────────────────

describe("the real manifest", () => {
  const manifest = loadManifest(ROOT);
  const applied = fs.existsSync(path.join(ROOT, "tests/quench", manifest.aggregator.to));

  it("agrees with the registry in tests/quench/_tags.mjs", () => {
    const fromManifest = Object.fromEntries(manifest.targets.map(t => [t.code, t.to]));
    const fromRegistry = Object.fromEntries(Object.entries(TAG_AREAS).map(([code, a]) => [code, `${a.folder}/${a.file}`]));
    expect(fromRegistry).toEqual(fromManifest);
  });

  it("covers every register function with its batch id unchanged (compared with the saved list)", () => {
    const saved = path.join(ROOT, BATCHES_FILE);
    if (!fs.existsSync(saved)) return; // docs/ is not in git: the file exists only on the machine that ran the snapshot
    const before = JSON.parse(fs.readFileSync(saved, "utf8")).batches;
    const after = extractBatches(fs.readFileSync(path.join(ROOT, "tests/quench/index.mjs"), "utf8"));
    expect(before).toHaveLength(95);
    // Batches retired on purpose (every test was covered by Vitest); the saved snapshot predates the removal.
    const RETIRED = new Set(["exalted2e.weaving"]);
    const kept = before.filter(b => !RETIRED.has(b.id));
    expect(kept).toHaveLength(94);
    expect(compareBatches(kept, after)).toEqual({ missing: [], added: [], sameCount: true });
  });

  it.skipIf(applied)("is valid against the tree before the move", () => {
    const io = {
      exists: p => fs.existsSync(path.join(ROOT, p)),
      indexText: toLf(fs.readFileSync(path.join(ROOT, "tests/quench/index.mjs"), "utf8")),
      testFiles: listQuenchFiles(ROOT).filter(f => f !== "tests/quench/index.mjs"),
      registry: TAG_AREAS,
    };
    expect(validateManifest(manifest, io)).toEqual([]);
  });

  it.skipIf(!applied)("has every target file after the move, each with its register function", () => {
    for (const t of manifest.targets) {
      const text = fs.readFileSync(path.join(ROOT, "tests/quench", t.to), "utf8");
      for (const fn of t.registers ?? []) expect(text, `${t.to} exports ${fn}`).toMatch(new RegExp(`export function ${fn}\\b`));
      for (const b of t.blocks ?? []) expect(text, `${t.to} exports ${b.fn}`).toMatch(new RegExp(`export function ${b.fn}\\b`));
    }
  });

  it.skipIf(applied)("plans cleanly: same test count, same batches, test code unchanged", () => {
    const io = {
      read: p => fs.readFileSync(path.join(ROOT, p), "utf8"),
      exists: p => fs.existsSync(path.join(ROOT, p)),
      testFiles: listQuenchFiles(ROOT).filter(f => f !== "tests/quench/index.mjs"),
      registry: TAG_AREAS,
    };
    const plan = planReorg(manifest, io);
    expect(plan.errors).toEqual([]);
    expect(plan.testsBefore).toBe(plan.testsAfter);
    expect(plan.batches).toBe(95);
  });
});
