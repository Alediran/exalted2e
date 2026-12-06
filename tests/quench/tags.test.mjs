// tests/quench/tags.test.mjs
// Vitest. Unit tests for the Quench tag parser and analyzer (inline fixtures), plus
// the guard over the real tests/quench tree.
//
// Guard modes come from ENFORCE_TAGS in tests/quench/_tags.mjs:
//   false (Phase 1)  only checks the parser still finds the tests, and prints the problems
//   true  (Phase 2)  every tag problem fails this file
import { describe, it, expect } from "vitest";
import {
  parseQuenchFile, analyzeTags, countErrors, scanQuench, summarize, renderAudit,
  TAG_FORMAT, areaCode,
} from "../../tools/ci/quench-tags.mjs";
import { TAG_AREAS, ENFORCE_TAGS } from "./_tags.mjs";

/** Build a fixture file from lines. */
const src = (...lines) => lines.join("\n");

const REGISTRY = {
  "CHAT-GMPOOL": { folder: "chat-cards", file: "gmpool.mjs", meaning: "test" },
};

describe("parseQuenchFile", () => {
  it("reads double-quoted, single-quoted and template titles", () => {
    const text = src(
      'export function registerX({ describe, it }) {',
      '  describe("Group", () => {',
      '    it("[CHAT-GMPOOL-01] first", async () => {});',
      "    it('[CHAT-GMPOOL-02] second', async () => {});",
      '    it(`[CHAT-GMPOOL-03] third`, async () => {});',
      '  });',
      '}',
    );
    const found = parseQuenchFile(text, "tests/quench/x.mjs");
    expect(found.map(e => e.tag)).toEqual(["CHAT-GMPOOL-01", "CHAT-GMPOOL-02", "CHAT-GMPOOL-03"]);
    expect(found.map(e => e.line)).toEqual([3, 4, 5]);
    expect(found[0].rawTitle).toBe("[CHAT-GMPOOL-01] first");
    expect(found.every(e => e.computed === false)).toBe(true);
    expect(found.every(e => e.file === "tests/quench/x.mjs")).toBe(true);
  });

  it("returns tag null for a title with no tag", () => {
    const found = parseQuenchFile('    it("renders the card", () => {});', "a.mjs");
    expect(found).toHaveLength(1);
    expect(found[0].tag).toBeNull();
  });

  it("keeps plain-number and old-style tags as text", () => {
    const text = src('it("[58] one", () => {});', 'it("[CB-GP-1] two", () => {});');
    const found = parseQuenchFile(text, "a.mjs");
    expect(found.map(e => e.tag)).toEqual(["58", "CB-GP-1"]);
  });

  it("tracks describe nesting", () => {
    const text = src(
      'describe("Outer", () => {',
      '  describe("Inner", () => {',
      '    it("[A-B-01] deep", () => {});',
      '  });',
      '  it("[A-B-02] shallow", () => {});',
      '});',
      'it("[A-B-03] top", () => {});',
    );
    const found = parseQuenchFile(text, "a.mjs");
    expect(found.map(e => e.describePath)).toEqual([["Outer", "Inner"], ["Outer"], []]);
  });

  it("does not count describe() titles as tests", () => {
    const text = src('describe("[P1] looks like a tag", () => {', '  it("[A-B-01] x", () => {});', '});');
    const found = parseQuenchFile(text, "a.mjs");
    expect(found).toHaveLength(1);
    expect(found[0].describePath).toEqual(["[P1] looks like a tag"]);
  });

  it("reads it.skip and it.only", () => {
    const text = src('it.skip("[A-B-01] a", () => {});', 'it.only("[A-B-02] b", () => {});');
    expect(parseQuenchFile(text, "a.mjs").map(e => e.tag)).toEqual(["A-B-01", "A-B-02"]);
  });

  it("marks a template title with ${} as computed and keeps the base tag", () => {
    const text = src('it(`[ASHEET] ${type} sheet renders`, async () => {});');
    const [e] = parseQuenchFile(text, "a.mjs");
    expect(e.computed).toBe(true);
    expect(e.tag).toBe("ASHEET");
    expect(e.rawTitle).toBe("[ASHEET] ${type} sheet renders");
  });

  it("marks every test inside a for loop or forEach as computed", () => {
    const text = src(
      'describe("G", () => {',
      '  for (const type of types) {',
      '    it("[A-B-01] literal title in a loop", () => {});',
      '  }',
      '  it("[A-B-02] after the loop", () => {});',
      '  ["a", "b"].forEach(k => {',
      '    it("[A-B-03] in forEach", () => {});',
      '  });',
      '  it("[A-B-04] after forEach", () => {});',
      '});',
    );
    const found = parseQuenchFile(text, "a.mjs");
    expect(found.map(e => e.computed)).toEqual([true, false, true, false]);
  });

  it("marks a title that is joined with + or is not a string as computed", () => {
    const text = src('it("[A-B-01] part " + name, () => {});', 'it(title, () => {});');
    const found = parseQuenchFile(text, "a.mjs");
    expect(found.map(e => e.computed)).toEqual([true, true]);
    expect(found[1].tag).toBeNull();
  });

  it("reads a title that starts on the line after it(", () => {
    const text = src('it(', '  "[A-B-01] wrapped", () => {});');
    const [e] = parseQuenchFile(text, "a.mjs");
    expect(e.tag).toBe("A-B-01");
    expect(e.line).toBe(1);
  });

  it("ignores commented-out tests and `this.skip()` calls", () => {
    const text = src('// it("[A-B-01] gone", () => {});', '  /* it("[A-B-02] gone too") */', 'if (!x) this.skip();');
    expect(parseQuenchFile(text, "a.mjs")).toEqual([]);
  });

  it("handles escaped quotes inside a title", () => {
    const [e] = parseQuenchFile('it("[A-B-01] says \\"hi\\"", () => {});', "a.mjs");
    expect(e.rawTitle).toBe('[A-B-01] says "hi"');
  });

  it("accepts CRLF line endings", () => {
    const found = parseQuenchFile('it("[A-B-01] a", () => {});\r\nit("[A-B-02] b", () => {});\r\n', "a.mjs");
    expect(found).toHaveLength(2);
  });
});

describe("analyzeTags", () => {
  const e = (tag, over = {}) => ({
    file: "tests/quench/chat-cards/gmpool.mjs", line: 1, rawTitle: `[${tag}] x`,
    tag, computed: false, describePath: [], ...over,
  });

  it("accepts a valid, registered tag in its own file", () => {
    const problems = analyzeTags([e("CHAT-GMPOOL-01"), e("CHAT-GMPOOL-02", { line: 2 })], REGISTRY);
    expect(countErrors(problems)).toBe(0);
  });

  it("reports a repeated tag with all its places", () => {
    const problems = analyzeTags([e("CHAT-GMPOOL-01"), e("CHAT-GMPOOL-01", { line: 9 })], REGISTRY);
    expect(problems.duplicates).toHaveLength(1);
    expect(problems.duplicates[0].tag).toBe("CHAT-GMPOOL-01");
    expect(problems.duplicates[0].entries.map(x => x.line)).toEqual([1, 9]);
  });

  it("reports a repeated plain number and a repeated old tag too", () => {
    const problems = analyzeTags([e("58"), e("58", { line: 2 }), e("CB-GP-1"), e("CB-GP-1", { line: 4 })], REGISTRY);
    expect(problems.duplicates.map(d => d.tag).sort()).toEqual(["58", "CB-GP-1"]);
  });

  it("reports a missing tag", () => {
    const problems = analyzeTags([e(null, { rawTitle: "no tag" })], REGISTRY);
    expect(problems.missing).toHaveLength(1);
  });

  it("separates plain numbers from other bad formats", () => {
    const problems = analyzeTags([e("58"), e("CB-GP-1"), e("DLG"), e("chat-gmpool-01"), e("CHAT-GMPOOL-1")], REGISTRY);
    expect(problems.plainNumber.map(x => x.tag)).toEqual(["58"]);
    expect(problems.badFormat.map(x => x.tag)).toEqual(["CB-GP-1", "DLG", "chat-gmpool-01", "CHAT-GMPOOL-1"]);
  });

  it("reports an unknown AREA-FEATURE code", () => {
    const problems = analyzeTags([e("CHAT-NOPE-01")], REGISTRY);
    expect(problems.unknownArea).toHaveLength(1);
  });

  it("reports a registered tag that sits in the wrong file", () => {
    const problems = analyzeTags([e("CHAT-GMPOOL-01", { file: "tests/quench/combat/other.mjs" })], REGISTRY);
    expect(problems.wrongFile).toHaveLength(1);
    expect(problems.wrongFile[0].expected).toBe("tests/quench/chat-cards/gmpool.mjs");
  });

  it("lists computed titles but does not count them as errors", () => {
    const problems = analyzeTags([e("CHAT-GMPOOL-01", { computed: true })], REGISTRY);
    expect(problems.computed).toHaveLength(1);
    expect(countErrors(problems)).toBe(0);
  });

  it("does not treat Object.prototype names as registered areas", () => {
    expect(areaCode("CHAT-GMPOOL-03")).toBe("CHAT-GMPOOL");
    const problems = analyzeTags([e("CONSTRUCTOR-TOSTRING-01")], REGISTRY);
    expect(problems.unknownArea).toHaveLength(1);
  });
});

describe("TAG_FORMAT", () => {
  it.each(["CHAT-GMPOOL-03", "A-B-01", "MASS2-PHASE9-120", "CB2-X1-10"])("accepts %s", tag => {
    expect(TAG_FORMAT.test(tag)).toBe(true);
  });
  it.each(["58", "CB-GP-1", "CHAT-GMPOOL", "chat-gmpool-03", "CHAT-GMPOOL-1234", "CHAT-GM_POOL-03", "-A-01", "2A-B-01"])("rejects %s", tag => {
    expect(TAG_FORMAT.test(tag)).toBe(false);
  });
});

describe("renderAudit", () => {
  it("prints the totals and is the same on every run", () => {
    const entries = parseQuenchFile(src('it("[58] a", () => {});', 'it("b", () => {});', 'it("[CHAT-GMPOOL-01] c", () => {});'), "tests/quench/x.mjs");
    const scan = { files: [{ file: "tests/quench/x.mjs", tests: 3 }], entries };
    const problems = analyzeTags(entries, REGISTRY);
    const md = renderAudit(scan, problems);
    expect(md).toContain("| Tests | 3 |");
    expect(md).toContain("| Plain number (such as 58) | 1 |");
    expect(md).toContain("| Untagged | 1 |");
    expect(md).toContain("| New style (AREA-FEATURE-NN) | 1 |");
    expect(renderAudit(scan, problems)).toBe(md);
    expect(summarize(scan, problems)).toMatchObject({ tests: 3, tagged: 2, plainNumber: 1, untagged: 1, wellFormed: 1 });
  });
});

describe("registry (tests/quench/_tags.mjs)", () => {
  it("has only well-formed codes, each with a folder, a .mjs file and a meaning", () => {
    for (const [code, area] of Object.entries(TAG_AREAS)) {
      expect(TAG_FORMAT.test(`${code}-01`), `${code} is AREA-FEATURE`).toBe(true);
      expect(area.folder, `${code} folder`).toMatch(/^[a-z][a-z0-9-]*(\/[a-z][a-z0-9-]*)*$/);
      expect(area.file, `${code} file`).toMatch(/^[a-z][a-z0-9-]*\.mjs$/);
      expect(area.meaning.length, `${code} meaning`).toBeGreaterThan(0);
    }
  });

  it("gives each file to one code only", () => {
    const places = Object.values(TAG_AREAS).map(a => `${a.folder}/${a.file}`);
    expect(new Set(places).size).toBe(places.length);
  });

  it("keeps the keys sorted", () => {
    const keys = Object.keys(TAG_AREAS);
    expect(keys).toEqual([...keys].sort());
  });
});

describe("guard over the real tests/quench tree", () => {
  // Phase 3 may delete tests. Lower this only on purpose.
  const MIN_TESTS = 600;
  const scan = scanQuench();
  const problems = analyzeTags(scan.entries, TAG_AREAS);

  it("the parser finds the known number of tests", () => {
    expect(scan.entries.length).toBeGreaterThanOrEqual(MIN_TESTS);
    expect(scan.files.length).toBeGreaterThan(50);
  });

  it(ENFORCE_TAGS ? "has no tag problems (enforce mode)" : "reports tag problems without failing (report mode)", () => {
    const errors = countErrors(problems);
    if (!ENFORCE_TAGS) {
      const s = summarize(scan, problems);
      console.info(
        `[quench tags] report mode: ${errors} problem(s). ` +
        `tests ${s.tests}, new ${s.wellFormed}, old ${s.oldStyle}, plain ${s.plainNumber}, ` +
        `untagged ${s.untagged}, repeated tags ${s.duplicateTags}, computed ${s.computed}. ` +
        "Details: node tools/ci/quench-tags.mjs report",
      );
      return;
    }
    const lines = [];
    for (const d of problems.duplicates) lines.push(`duplicate ${d.tag}: ${d.entries.map(x => `${x.file}:${x.line}`).join(", ")}`);
    for (const kind of ["missing", "plainNumber", "badFormat", "unknownArea", "wrongFile"]) {
      for (const x of problems[kind]) lines.push(`${kind} ${x.file}:${x.line} [${x.tag ?? ""}]`);
    }
    expect(lines).toEqual([]);
  });
});
