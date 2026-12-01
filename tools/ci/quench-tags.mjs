// tools/ci/quench-tags.mjs
// Reads the Quench test files as text (it never runs them) and checks that every
// it() title starts with one unique tag of the form AREA-FEATURE-NN.
//
//   node tools/ci/quench-tags.mjs report   write docs/quench-audit.md, exit 0
//   node tools/ci/quench-tags.mjs check    print the problems, exit 1 when there are any
//
// tests/quench/tags.test.mjs uses parseQuenchFile() and analyzeTags() as the guard.
// The allowed codes live in tests/quench/_tags.mjs (TAG_AREAS).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { TAG_AREAS } from "../../tests/quench/_tags.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const QUENCH_DIR = "tests/quench";
export const AUDIT_FILE = "docs/quench-audit.md";

/** AREA-FEATURE-NN: two code words and a 2 or 3 digit counter. */
export const TAG_FORMAT = /^[A-Z][A-Z0-9]*-[A-Z][A-Z0-9]*-\d{2,3}$/;
/** An old tag that is only a number, such as [58]. */
export const PLAIN_NUMBER = /^\d+$/;

const CALL_RE = /^(\s*)(describe|it)(?:\.(skip|only))?\(\s*(.*)$/;
const LOOP_RE = /^\s*(?:for\s*(?:await\s*)?\(|.*\.(?:forEach|map|flatMap)\s*\()/;
const TAG_RE = /^\s*\[([^\]]+)\]/;

/** Read a quoted string at the start of `s`. Returns null when `s` does not start with a quote. */
function readLiteral(s) {
  const q = s[0];
  if (q !== '"' && q !== "'" && q !== "`") return null;
  let value = "";
  for (let i = 1; i < s.length; i++) {
    const c = s[i];
    if (c === "\\") { value += s[i + 1] ?? ""; i++; continue; }
    if (c === q) return { value, rest: s.slice(i + 1), closed: true, template: q === "`" };
    value += c;
  }
  return { value, rest: "", closed: false, template: q === "`" };
}

/**
 * Find every it(...) in one Quench file.
 *
 * It reads line by line. A call is `describe(` or `it(` (also `.skip` and `.only`)
 * at the start of a line. Indentation tells which describe() blocks and which
 * loops (`for (...)`, `.forEach(`, `.map(`) enclose the call.
 *
 * @param {string} text     file content
 * @param {string} relPath  path with forward slashes, relative to the repo root
 * @returns {{file:string, line:number, rawTitle:string, tag:string|null,
 *            computed:boolean, describePath:string[]}[]}
 *   `computed` is true when the title is built at run time: a template with ${},
 *   a "+" join, a variable, or any title inside a loop.
 */
export function parseQuenchFile(text, relPath) {
  const lines = text.split(/\r?\n/);
  const entries = [];
  const describes = [];
  const loops = [];
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) continue;
    const indent = line.length - line.trimStart().length;
    while (describes.length && describes.at(-1).indent >= indent) describes.pop();
    while (loops.length && loops.at(-1) >= indent) loops.pop();

    const m = CALL_RE.exec(line);
    if (!m) {
      if (LOOP_RE.test(line)) loops.push(indent);
      continue;
    }
    let rest = m[4];
    if (!rest && lines[n + 1] !== undefined) rest = lines[n + 1].trim(); // title on the next line
    const lit = readLiteral(rest);
    let rawTitle;
    let computed;
    if (!lit) {
      rawTitle = rest;
      computed = true;
    } else {
      rawTitle = lit.value;
      computed = !lit.closed
        || (lit.template && lit.value.includes("${"))
        || /^\s*\+/.test(lit.rest)
        || loops.length > 0;
    }
    if (m[2] === "describe") {
      describes.push({ indent, title: rawTitle });
      continue;
    }
    const t = TAG_RE.exec(rawTitle);
    entries.push({
      file: relPath,
      line: n + 1,
      rawTitle,
      tag: t ? t[1].trim() : null,
      computed,
      describePath: describes.map(d => d.title),
    });
  }
  return entries;
}

/** "CHAT-GMPOOL-03" -> "CHAT-GMPOOL" */
export function areaCode(tag) {
  return tag.replace(/-\d+$/, "");
}

/**
 * Sort the entries into problem lists.
 *
 * duplicates   a tag used by more than one test (any tag, old style too)
 * missing      no [TAG] at the start of the title
 * plainNumber  the tag is only digits, such as [58]
 * badFormat    a tag that is not AREA-FEATURE-NN (old style such as CB-GP-1)
 * unknownArea  a well-formed tag whose AREA-FEATURE is not in the registry
 * wrongFile    a registered tag found in a file other than the registry's folder/file
 * computed     titles built at run time (loops). Information only: see countErrors.
 *
 * @param {ReturnType<typeof parseQuenchFile>} entries
 * @param {Record<string,{folder:string,file:string,meaning:string}>} registry
 */
export function analyzeTags(entries, registry) {
  const problems = {
    duplicates: [], missing: [], plainNumber: [], badFormat: [],
    unknownArea: [], wrongFile: [], computed: [],
  };
  const byTag = new Map();
  for (const e of entries) {
    if (e.computed) problems.computed.push(e);
    if (e.tag === null) { problems.missing.push(e); continue; }
    if (!byTag.has(e.tag)) byTag.set(e.tag, []);
    byTag.get(e.tag).push(e);
    if (PLAIN_NUMBER.test(e.tag)) { problems.plainNumber.push(e); continue; }
    if (!TAG_FORMAT.test(e.tag)) { problems.badFormat.push(e); continue; }
    const area = Object.hasOwn(registry, areaCode(e.tag)) ? registry[areaCode(e.tag)] : null;
    if (!area) { problems.unknownArea.push(e); continue; }
    const expected = `${QUENCH_DIR}/${area.folder}/${area.file}`;
    if (e.file !== expected) problems.wrongFile.push({ ...e, expected });
  }
  for (const [tag, list] of byTag) {
    if (list.length > 1) problems.duplicates.push({ tag, entries: list });
  }
  return problems;
}

/**
 * How many problems count as errors. `computed` is left out: a loop title such as
 * `[ASHEET] ${type} ...` is allowed once it carries a valid base tag, and the
 * other lists already judge that tag.
 */
export function countErrors(problems) {
  return Object.entries(problems)
    .filter(([kind]) => kind !== "computed")
    .reduce((sum, [, list]) => sum + list.length, 0);
}

/** Every .mjs file under tests/quench that can hold tests, sorted, as repo-relative paths. */
export function listQuenchFiles(root = ROOT) {
  const out = [];
  const walk = dir => {
    for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) { if (e.name !== "_helpers") walk(rel); continue; }
      if (!e.name.endsWith(".mjs") || e.name.endsWith(".test.mjs") || e.name === "_tags.mjs") continue;
      out.push(rel);
    }
  };
  walk(QUENCH_DIR);
  return out.sort();
}

/** Parse every Quench file. Returns { files: [{ file, tests }], entries }. */
export function scanQuench(root = ROOT) {
  const files = [];
  const entries = [];
  for (const rel of listQuenchFiles(root)) {
    const found = parseQuenchFile(fs.readFileSync(path.join(root, rel), "utf8"), rel);
    files.push({ file: rel, tests: found.length });
    entries.push(...found);
  }
  return { files, entries };
}

/** The totals the audit prints. */
export function summarize(scan, problems) {
  const tests = scan.entries.length;
  const plain = problems.plainNumber.length;
  const old = problems.badFormat.length;
  const untagged = problems.missing.length;
  return {
    files: scan.files.length,
    filesWithTests: scan.files.filter(f => f.tests > 0).length,
    tests,
    tagged: tests - untagged,
    wellFormed: tests - untagged - plain - old,
    oldStyle: old,
    plainNumber: plain,
    untagged,
    duplicateTags: problems.duplicates.length,
    duplicateTests: problems.duplicates.reduce((n, d) => n + d.entries.length, 0),
    computed: problems.computed.length,
  };
}

function kindOf(e) {
  if (e.tag === null) return "no tag";
  if (PLAIN_NUMBER.test(e.tag)) return "plain number";
  if (!TAG_FORMAT.test(e.tag)) return "old style";
  return "new style";
}

/** The text of docs/quench-audit.md. Same input, same output (no dates). */
export function renderAudit(scan, problems) {
  const s = summarize(scan, problems);
  const out = [];
  out.push("# Quench audit", "");
  out.push("Generated by `node tools/ci/quench-tags.mjs report`. Do not edit by hand.", "");
  out.push("## Totals", "");
  out.push("| Measure | Count |", "|---|---|");
  out.push(`| Files scanned | ${s.files} |`);
  out.push(`| Files with tests | ${s.filesWithTests} |`);
  out.push(`| Tests | ${s.tests} |`);
  out.push(`| Tagged (any style) | ${s.tagged} |`);
  out.push(`| New style (AREA-FEATURE-NN) | ${s.wellFormed} |`);
  out.push(`| Old style (letters and digits) | ${s.oldStyle} |`);
  out.push(`| Plain number (such as 58) | ${s.plainNumber} |`);
  out.push(`| Untagged | ${s.untagged} |`);
  out.push(`| Tags used more than once | ${s.duplicateTags} (${s.duplicateTests} tests) |`);
  out.push(`| Computed titles (loops) | ${s.computed} |`, "");

  out.push("## Tests per file", "");
  out.push("| File | Tests | New | Old | Plain | None | Computed |", "|---|---|---|---|---|---|---|");
  for (const f of scan.files.filter(x => x.tests > 0)) {
    const mine = scan.entries.filter(e => e.file === f.file);
    const n = kind => mine.filter(e => kindOf(e) === kind).length;
    out.push(`| ${f.file} | ${f.tests} | ${n("new style")} | ${n("old style")} | ${n("plain number")} | ${n("no tag")} | ${mine.filter(e => e.computed).length} |`);
  }
  out.push("");

  out.push("## Tags used more than once", "");
  if (!problems.duplicates.length) out.push("None.", "");
  for (const d of problems.duplicates) {
    out.push(`- \`${d.tag}\`: ${d.entries.map(e => `${e.file}:${e.line}`).join(", ")}`);
  }
  if (problems.duplicates.length) out.push("");

  out.push("## Computed titles", "");
  if (!problems.computed.length) out.push("None.", "");
  for (const e of problems.computed) out.push(`- ${e.file}:${e.line} \`${e.rawTitle}\``);
  if (problems.computed.length) out.push("");

  out.push("## Every test", "");
  for (const f of scan.files.filter(x => x.tests > 0)) {
    out.push(`### ${f.file}`, "");
    for (const e of scan.entries.filter(x => x.file === f.file)) {
      const tag = e.tag === null ? "-" : e.tag;
      out.push(`- L${e.line} \`${tag}\` (${kindOf(e)}${e.computed ? ", computed" : ""}) ${e.rawTitle.replace(/^\s*\[[^\]]+\]\s*/, "")}`);
    }
    out.push("");
  }
  return out.join("\n");
}

function printProblems(problems, limit = 10) {
  const show = (label, list, fmt) => {
    console.log(`${label}: ${list.length}`);
    for (const item of list.slice(0, limit)) console.log(`  ${fmt(item)}`);
    if (list.length > limit) console.log(`  ... and ${list.length - limit} more (see docs/quench-audit.md)`);
  };
  const at = e => `${e.file}:${e.line} ${e.rawTitle.slice(0, 70)}`;
  show("duplicate tags", problems.duplicates, d => `${d.tag}  ${d.entries.map(e => `${e.file}:${e.line}`).join(", ")}`);
  show("missing tag", problems.missing, at);
  show("plain-number tag", problems.plainNumber, at);
  show("bad format", problems.badFormat, at);
  show("unknown area", problems.unknownArea, at);
  show("wrong file", problems.wrongFile, e => `${at(e)}  expected ${e.expected}`);
  console.log(`computed titles (information only): ${problems.computed.length}`);
}

function main(mode, root = ROOT) {
  const scan = scanQuench(root);
  const problems = analyzeTags(scan.entries, TAG_AREAS);
  if (mode === "report") {
    const target = path.join(root, AUDIT_FILE);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, renderAudit(scan, problems) + "\n");
    const s = summarize(scan, problems);
    console.log(`${AUDIT_FILE}: ${s.tests} tests in ${s.filesWithTests} files`);
    console.log(`tagged ${s.tagged} (new ${s.wellFormed}, old ${s.oldStyle}, plain ${s.plainNumber}), untagged ${s.untagged}, repeated tags ${s.duplicateTags}, computed ${s.computed}`);
    return 0;
  }
  printProblems(problems);
  const errors = countErrors(problems);
  console.log(errors ? `${errors} tag problem(s)` : "quench tags OK");
  return errors ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const mode = process.argv[2] ?? "check";
  if (!["check", "report"].includes(mode)) {
    console.error("usage: node tools/ci/quench-tags.mjs check|report");
    process.exit(2);
  }
  process.exit(main(mode));
}
