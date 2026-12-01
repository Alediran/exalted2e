// tests/ci/quench-reorg.test.mjs
// Vitest. Unit tests for the pure functions of tools/ci/quench-reorg.mjs (inline fixtures).
// The plan, the CLI and the real manifest are tested in quench-reorg-run.test.mjs.
import { describe, it, expect } from "vitest";
import {
  toLf, detectEol, withEol, parseImports, usesName, rewriteRelativeImports, retargetSelfPath,
  dropImportNames, assignTags, stripDescribeTagPrefixes, findDescribeBlocks, buildSplitFile,
  buildSharedHelper, buildAggregator, cutAtMarker, extractBatches, compareBatches, regroupIndex,
  validateManifest, normalizeForBodyCheck, compareLineSets, renderTagMap, APPLIED_MARKER,
} from "../../tools/ci/quench-reorg.mjs";
import { parseQuenchFile } from "../../tools/ci/quench-tags.mjs";
import { src, BUGFIX, INDEX, TARGETS, MANIFEST, FIXTURE_FILES as files } from "./_quench-reorg-fixtures.mjs";

describe("line endings", () => {
  it("detects, removes and restores CRLF", () => {
    expect(detectEol("a\r\nb\r\n")).toBe("\r\n");
    expect(detectEol("a\nb\n")).toBe("\n");
    expect(toLf("a\r\nb\r\n")).toBe("a\nb\n");
    expect(withEol("a\nb\n", "\r\n")).toBe("a\r\nb\r\n");
    expect(withEol("a\nb\n", "\n")).toBe("a\nb\n");
  });
});

describe("parseImports and usesName", () => {
  it("reads one-line, multi-line, aliased and quoted imports", () => {
    const text = src(
      'import { a, b as c } from "../_helpers/x.mjs";',
      "import {",
      "  buildTree,",
      "  getCharmState,",
      "} from '../../module/y.mjs';",
      "import def from './z.mjs';",
      "const x = 1;",
    );
    const found = parseImports(text);
    expect(found.map(i => i.spec)).toEqual(["../_helpers/x.mjs", "../../module/y.mjs", "./z.mjs"]);
    expect(found[0].names).toEqual([{ imported: "a", local: "a" }, { imported: "b", local: "c" }]);
    expect(found[1].names.map(n => n.local)).toEqual(["buildTree", "getCharmState"]);
    expect(found[2].hasDefault).toBe(true);
  });

  it("finds a used name as a word and not as a property", () => {
    expect(usesName("await sweep();", "sweep")).toBe(true);
    expect(usesName("foo.sweep()", "sweep")).toBe(false);
    expect(usesName("sweeper()", "sweep")).toBe(false);
    expect(usesName("${TPL('x')}", "TPL")).toBe(true);
  });
});

describe("rewriteRelativeImports", () => {
  const from = "tests/quench/charm-tree-dialog.mjs";
  const to = "tests/quench/sheets/charm-tree-dialog.mjs";

  it("adds one level when the file moves one folder down", () => {
    const text = src(
      "import { sweep } from './_helpers/cleanup.mjs';",
      'import { X } from "../../module/apps/x.mjs";',
      'const m = await import("../../module/y.mjs");',
    );
    const r = rewriteRelativeImports(text, from, to);
    expect(r.text).toBe(src(
      "import { sweep } from '../_helpers/cleanup.mjs';",
      'import { X } from "../../../module/apps/x.mjs";',
      'const m = await import("../../../module/y.mjs");',
    ));
    expect(r.changes).toHaveLength(3);
  });

  it("leaves paths alone when the folder depth stays the same", () => {
    const text = src('import { a } from "../_helpers/a.mjs";', 'await import("../../../module/b.mjs");');
    const r = rewriteRelativeImports(text, "tests/quench/combat/x.mjs", "tests/quench/charms/x.mjs");
    expect(r.text).toBe(text);
    expect(r.changes).toEqual([]);
  });

  it("does not touch absolute paths or other strings", () => {
    const text = src('await import("/systems/exalted2e/module/apps/j.mjs");', 'const s = "../_helpers/not-an-import";');
    expect(rewriteRelativeImports(text, "tests/quench/a/x.mjs", "tests/quench/b/c/x.mjs").text).toBe(text);
  });

  it("points at the new place of another moved file", () => {
    const text = 'import { h } from "./helper.mjs";';
    const r = rewriteRelativeImports(text, "tests/quench/a/x.mjs", "tests/quench/a/x.mjs", { "tests/quench/a/helper.mjs": "tests/quench/b/helper.mjs" });
    expect(r.text).toBe('import { h } from "../b/helper.mjs";');
  });

  it("refuses CRLF text", () => {
    expect(() => rewriteRelativeImports("a\r\n", from, to)).toThrow(/LF/);
  });
});

describe("retargetSelfPath and dropImportNames", () => {
  it("changes the self reference in a comment", () => {
    expect(retargetSelfPath("// tests/quench/a/x.mjs\nx", "tests/quench/a/x.mjs", "tests/quench/b/x.mjs")).toBe("// tests/quench/b/x.mjs\nx");
  });

  it("drops a name, and the whole import when it was the only one", () => {
    const text = src('import { a, b } from "./x.mjs";', 'import { c } from "./y.mjs";', "use(a);");
    expect(dropImportNames(text, ["b", "c"])).toBe(src('import { a } from "./x.mjs";', "use(a);"));
  });

  it("refuses to drop a name that is still used", () => {
    expect(() => dropImportNames(src('import { a } from "./x.mjs";', "a();"), ["a"])).toThrow(/still used/);
  });
});

describe("assignTags", () => {
  it("replaces plain and old tags, tags untagged titles, and numbers in file order", () => {
    const text = src(
      "describe('G', () => {",
      "  it(\"[58] plain\", () => {});",
      "  it('[CB-GP-1] old', () => {});",
      "  it(\"untagged\", async () => {});",
      "  it.skip(`[X] ${t} loop`, () => {});",
      "});",
    );
    const r = assignTags(text, "AA-BB");
    expect(r.text).toBe(src(
      "describe('G', () => {",
      "  it(\"[AA-BB-01] plain\", () => {});",
      "  it('[AA-BB-02] old', () => {});",
      "  it(\"[AA-BB-03] untagged\", async () => {});",
      "  it.skip(`[AA-BB-04] ${t} loop`, () => {});",
      "});",
    ));
    expect(r.changes.map(c => [c.oldTag, c.newTag])).toEqual([["58", "AA-BB-01"], ["CB-GP-1", "AA-BB-02"], [null, "AA-BB-03"], ["X", "AA-BB-04"]]);
  });

  it("changes only the title text of each it() line", () => {
    const text = src('  it("[7] a", async () => { await go("[9] not a tag"); });', '  it("b", () => { x("[1]"); });');
    const out = assignTags(text, "AA-BB").text;
    expect(out).toBe(src('  it("[AA-BB-01] a", async () => { await go("[9] not a tag"); });', '  it("[AA-BB-02] b", () => { x("[1]"); });'));
  });

  it("handles a title on the line after it(", () => {
    const text = src("it(", '  "[A-B-01] wrapped", () => {});', "it(", '  "plain", () => {});');
    const out = assignTags(text, "XX-YY").text;
    expect(out).toBe(src("it(", '  "[XX-YY-01] wrapped", () => {});', "it(", '  "[XX-YY-02] plain", () => {});'));
  });

  it("gives a file with no tests no changes", () => {
    expect(assignTags("const a = 1;\n", "AA-BB")).toEqual({ text: "const a = 1;\n", changes: [] });
  });

  it("reads back as valid tags", () => {
    const out = assignTags(src('it("[1] a", () => {});', 'it("b", () => {});'), "QQ-WW").text;
    expect(parseQuenchFile(out, "x").map(e => e.tag)).toEqual(["QQ-WW-01", "QQ-WW-02"]);
  });
});

describe("stripDescribeTagPrefixes", () => {
  it("removes [P5-289] from describe titles only", () => {
    const text = src('  describe("[P5-289] rollRally success", () => {', '    it("[x] [P5-1] keep", () => {});', '  describe(\'[P9-600] unit schema\', () => {');
    const r = stripDescribeTagPrefixes(text);
    expect(r.text).toBe(src('  describe("rollRally success", () => {', '    it("[x] [P5-1] keep", () => {});', "  describe('unit schema', () => {"));
    expect(r.changes.map(c => c.prefix)).toEqual(["P5-289", "P9-600"]);
  });
});

describe("findDescribeBlocks and buildSplitFile", () => {
  it("finds the blocks and their lines", () => {
    const blocks = findDescribeBlocks(BUGFIX);
    expect(blocks.map(b => [b.title, b.start + 1, b.end + 1])).toEqual([["First", 21, 26], ["Second", 28, 31]]);
  });

  it("refuses code at indent 2 inside a block", () => {
    expect(() => findDescribeBlocks(src('  describe("A", () => {', "  const x = 1;", "  });"))).toThrow(/indent 2/);
  });

  it("builds a file with only the imports the blocks use, plus the helper import", () => {
    const r = buildSplitFile({
      srcLf: BUGFIX, from: "sheets/b.mjs", to: "chat-cards/second.mjs",
      blocks: [{ describe: "Second", fn: "describeSecond" }],
      helperExports: ["waitFor", "place", "TPL"], helperSpec: "../_helpers/chat-cards.mjs",
    });
    expect(r.text).toContain('import { ExaltedRoll } from "../../../module/rolls/exalted-roll.mjs";');
    expect(r.text).toContain('import { place, TPL } from "../_helpers/chat-cards.mjs";');
    expect(r.text).not.toContain("sweep");
    expect(r.text).not.toContain("waitFor");
    expect(r.text).toContain("export function describeSecond(context) {\n  const { describe, it, assert, before, afterEach } = context;\n");
    expect(r.text).toContain('    it("[CB-2] two"');
    expect(r.ranges).toEqual([{ startLine: 28, endLine: 31 }]);
  });

  it("fails when a describe title is missing", () => {
    expect(() => buildSplitFile({ srcLf: BUGFIX, from: "a", to: "b", blocks: [{ describe: "Nope", fn: "x" }], helperExports: [], helperSpec: "x" })).toThrow(/found 0/);
  });
});

describe("buildSharedHelper and buildAggregator", () => {
  it("copies the helper region and adds export", () => {
    const text = buildSharedHelper({
      srcLf: BUGFIX, from: "sheets/b.mjs", to: "_helpers/chat-cards.mjs",
      importLines: ['import { register } from "./cleanup.mjs";', 'import { getTestScene } from "./world.mjs";'],
      exports: ["waitFor", "place", "TPL"],
    });
    expect(text).toContain("export async function waitFor(p) {\n  return p;\n}");
    expect(text).toContain("/** Place a token. */\nexport async function place(actor) {");
    expect(text).toContain("export const TPL = name => `x/${name}.hbs`;");
    expect(text).toContain('import { getTestScene } from "./world.mjs";');
    expect(text).not.toContain("registerBugfix");
  });

  it("fails when the file has other top-level code", () => {
    expect(() => buildSharedHelper({ srcLf: BUGFIX, from: "a", to: "b", importLines: [], exports: ["waitFor"] })).toThrow(/other top-level code/);
  });

  it("calls the describe functions in the given order", () => {
    const text = buildAggregator({
      to: "chat-cards/batch.mjs", register: "registerBugfix", order: ["describeB", "describeA", "describeC"],
      fnToFile: new Map([["describeA", "chat-cards/a.mjs"], ["describeB", "chat-cards/b.mjs"], ["describeC", "chat-cards/a.mjs"]]),
    });
    expect(text).toContain('import { describeB } from "./b.mjs";');
    expect(text).toContain('import { describeA, describeC } from "./a.mjs";');
    expect(text.indexOf("describeB(context);")).toBeLessThan(text.indexOf("describeA(context);"));
    expect(text.indexOf("describeA(context);")).toBeLessThan(text.indexOf("describeC(context);"));
  });
});

describe("cutAtMarker", () => {
  it("splits at the marker line", () => {
    const r = cutAtMarker(src("a", "", "// ── B ──", "b", ""), "// ── B");
    expect(r.before).toBe("a\n");
    expect(r.after).toBe("// ── B ──\nb\n");
    expect(r.markerLine).toBe(3);
  });
  it("fails when the marker is missing", () => {
    expect(() => cutAtMarker("a\n", "zzz")).toThrow(/not found/);
  });
});

describe("index.mjs helpers", () => {
  it("lists the batches and compares two lists", () => {
    const list = extractBatches(INDEX);
    expect(list).toEqual([{ id: "t.a", fn: "registerA" }, { id: "t.b", fn: "registerB" }, { id: "t.b2", fn: "registerB2" }, { id: "t.c", fn: "registerC" }]);
    expect(compareBatches(list, [...list].reverse())).toEqual({ missing: [], added: [], sameCount: true });
    expect(compareBatches(list, [{ id: "t.a", fn: "registerOther" }])).toMatchObject({ sameCount: false, added: ["t.a|registerOther"] });
  });

  const fnToFile = new Map([["registerA", "zeta/a.mjs"], ["registerB", "alpha/b.mjs"], ["registerB2", "alpha/b.mjs"], ["registerC", "alpha/c.mjs"]]);
  const fileRegisters = new Map([["zeta/a.mjs", ["registerA"]], ["alpha/b.mjs", ["registerB", "registerB2"]], ["alpha/c.mjs", ["registerC"]]]);

  it("groups imports and batches by folder and keeps every id and function", () => {
    const r = regroupIndex(INDEX, fnToFile, fileRegisters);
    expect(r.folders).toEqual(["alpha", "zeta"]);
    expect(r.text).toContain('import { registerB, registerB2 } from "./alpha/b.mjs";');
    expect(r.text).toContain('import { withSuiteTimeout } from "./_helpers/suite-timeout.mjs";');
    expect(r.text).toContain("// NOTE: kept");
    expect(r.text).toContain("  if (x) y();");
    expect(r.text.indexOf('"t.b"')).toBeLessThan(r.text.indexOf('"t.a"'));
    expect(compareBatches(extractBatches(INDEX), extractBatches(r.text))).toEqual({ missing: [], added: [], sameCount: true });
    expect(r.text).not.toContain("./old/");
  });

  it("keeps the old batch order with keepOrder", () => {
    const r = regroupIndex(INDEX, fnToFile, fileRegisters, { keepOrder: true });
    expect(extractBatches(r.text).map(b => b.id)).toEqual(["t.a", "t.b", "t.b2", "t.c"]);
  });

  it("fails when a function has no target file", () => {
    expect(() => regroupIndex(INDEX, new Map(), fileRegisters)).toThrow(/no target file/);
  });
});

const okIo = (over = {}) => ({
  exists: p => files.includes(p),
  indexText: INDEX,
  testFiles: files,
  ...over,
});

describe("validateManifest", () => {
  it("accepts a good manifest", () => {
    expect(validateManifest(MANIFEST, okIo())).toEqual([]);
  });

  it("reports a missing source, a repeated target and a repeated code", () => {
    const m = { version: 1, targets: [TARGETS[0], { ...TARGETS[1], to: "one/a.mjs", code: "ONE-A", from: "old/zz.mjs" }, TARGETS[2]] };
    const errors = validateManifest(m, okIo());
    expect(errors.some(e => /old\/zz\.mjs does not exist/.test(e))).toBe(true);
    expect(errors.some(e => /targets are not unique/.test(e))).toBe(true);
    expect(errors.some(e => /ONE-A is used twice/.test(e))).toBe(true);
  });

  it("reports a source file that has tests but is not in the manifest", () => {
    const errors = validateManifest(MANIFEST, okIo({ testFiles: [...files, "tests/quench/old/d.mjs"] }));
    expect(errors).toContain("tests/quench/old/d.mjs is not in the manifest");
  });

  it("reports register functions that do not match index.mjs", () => {
    const m = { version: 1, targets: [TARGETS[0], { ...TARGETS[1], registers: ["registerB"] }, { ...TARGETS[2], registers: ["registerC", "registerGhost"] }] };
    const errors = validateManifest(m, okIo());
    expect(errors).toContain("index.mjs registers registerB2 but the manifest does not list it");
    expect(errors).toContain("the manifest lists registerGhost but index.mjs does not register it");
  });

  it("reports a target that already exists and is not its own source", () => {
    const errors = validateManifest(MANIFEST, okIo({ exists: p => files.includes(p) || p === "tests/quench/one/a.mjs" }));
    expect(errors.some(e => /one\/a\.mjs already exists/.test(e))).toBe(true);
  });

  it("checks the registry both ways", () => {
    const registry = {
      "ONE-A": { folder: "one", file: "a.mjs", meaning: "x" },
      "ONE-B": { folder: "one", file: "wrong.mjs", meaning: "x" },
      "EXTRA-X": { folder: "x", file: "x.mjs", meaning: "x" },
    };
    const errors = validateManifest(MANIFEST, okIo({ registry }));
    expect(errors).toContain("TWO-C is not in TAG_AREAS");
    expect(errors).toContain("ONE-B: registry says one/wrong.mjs, manifest says one/b.mjs");
    expect(errors).toContain("TAG_AREAS has EXTRA-X but the manifest has no target for it");
  });

  it("checks the aggregator and blocks", () => {
    const m = {
      version: 1,
      sharedHelper: { to: "_helpers/h.mjs", from: "old/a.mjs", importLines: [], exports: [] },
      aggregator: { to: "one/batch.mjs", from: "old/a.mjs", register: "registerA", order: ["fnX"] },
      targets: [
        { to: "one/a.mjs", code: "ONE-A", from: "old/a.mjs", blocks: [{ describe: "G", fn: "fnX" }, { describe: "H", fn: "fnY" }] },
        TARGETS[1], TARGETS[2],
      ],
    };
    const errors = validateManifest(m, okIo());
    expect(errors).toContain("aggregator.order must list every block function exactly once");
  });
});

describe("normalizeForBodyCheck and compareLineSets", () => {
  it("ignores tags, imports, comments, wrappers and export, but not test code", () => {
    const before = src('import { a } from "../x.mjs";', "// c", "export function registerX(context) {", "  const { describe, it } = context;", '  describe("[P1-2] G", () => {', '    it("[58] t", () => { go(); });', "  });", "}");
    const after = src('import { a } from "../../x.mjs";', "export function describeX(context) {", "  const { describe, it } = context;", '  describe("G", () => {', '    it("[AA-BB-01] t", () => { go(); });', "  });", "}", "");
    expect(compareLineSets(normalizeForBodyCheck(before), normalizeForBodyCheck(after)).equal).toBe(true);
    const changed = after.replace("go()", "stop()");
    const diff = compareLineSets(normalizeForBodyCheck(before), normalizeForBodyCheck(changed));
    expect(diff.equal).toBe(false);
    expect(diff.onlyBefore).toHaveLength(1);
    expect(diff.onlyAfter).toHaveLength(1);
  });
});

describe("renderTagMap", () => {
  it("has the marker and one table row per test", () => {
    const md = renderTagMap([{ oldTag: "CB-1", oldFile: "tests/quench/a.mjs", oldLine: 4, newTag: "AA-BB-01", newFile: "tests/quench/b.mjs", newLine: 9 }], { tests: 1, files: 1, describePrefixes: 0 });
    expect(md).toContain(APPLIED_MARKER);
    expect(md).toContain("| CB-1 | tests/quench/a.mjs:4 | AA-BB-01 | tests/quench/b.mjs:9 |");
  });
});
