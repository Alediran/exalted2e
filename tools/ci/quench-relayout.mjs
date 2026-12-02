// tools/ci/quench-relayout.mjs
// One-off tool, already applied. Moved the Quench files to the v2 layout and renamed the batch
// ids and display names, from docs/quench-layout-v2.json. It stays in the repo for history.
//
//   node tools/ci/quench-relayout.mjs dry-run   print the plan, change nothing
//   node tools/ci/quench-relayout.mjs apply     do the plan
//
// The mass-combat split is not part of this tool: tests/quench/mass/mass-combat.mjs and its
// 14 batches stay as they are. The pure functions below are tested in tests/ci/quench-relayout.test.mjs.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const MANIFEST_FILE = "docs/quench-layout-v2.json";
export const MOVES_FILE = "docs/quench-relayout-moves.txt";
export const INDEX_FILE = "tests/quench/index.mjs";
export const TAGS_FILE = "tests/quench/_tags.mjs";
export const ID_FILES = ["tools/ci/run-quench.mjs", ".github/workflows/test.yml"];
export const RETIRE = [
  "tools/ci/quench-reorg.mjs",
  "tools/ci/quench-reorg-manifest.json",
  "tests/ci/quench-reorg.test.mjs",
  "tests/ci/quench-reorg-run.test.mjs",
  "tests/ci/_quench-reorg-fixtures.mjs",
  "docs/quench-batches-before.json",
];
const MASS_CODE = "MASS-COMBAT";

const posix = path.posix;

export function detectEol(text) { return text.includes("\r\n") ? "\r\n" : "\n"; }

/** old path -> new path for every file whose place changes. `skip` is a set of source paths to leave. */
export function buildMoveMap(files, skip = new Set()) {
  const map = new Map();
  for (const f of files) {
    if (f.from === f.to || skip.has(f.from)) continue;
    if (map.has(f.from)) throw new Error(`duplicate source ${f.from}`);
    map.set(f.from, f.to);
  }
  const targets = new Set();
  for (const to of map.values()) {
    if (targets.has(to)) throw new Error(`duplicate target ${to}`);
    targets.add(to);
  }
  return map;
}

const SPEC_RES = [
  /(\bfrom\s*)(["'])(\.{1,2}\/[^"'\n]*)\2/g,        // import ... from "x" and export ... from "x"
  /(\bimport\s*)(["'])(\.{1,2}\/[^"'\n]*)\2/g,      // import "x"
  /(\bimport\s*\(\s*)(["'])(\.{1,2}\/[^"'\n]*)\2/g, // import("x")
];

/**
 * Rewrite relative specifiers so each still reaches the same target.
 * oldPath/newPath: repo-relative path of this file before and after. moveMap: old -> new for moved
 * targets. exists(oldPath): true when that file exists in the old tree.
 * Returns { text, count }.
 */
export function rewriteSpecifiers(text, { oldPath, newPath, moveMap, exists }) {
  let count = 0;
  const oldDir = posix.dirname(oldPath);
  const newDir = posix.dirname(newPath);
  let out = text;
  for (const re of SPEC_RES) {
    out = out.replace(re, (whole, pre, q, spec) => {
      const target = posix.normalize(posix.join(oldDir, spec));
      if (!moveMap.has(target) && !exists(target)) return whole;
      const newTarget = moveMap.get(target) ?? target;
      let next = posix.relative(newDir, newTarget);
      if (!next.startsWith(".")) next = `./${next}`;
      if (next === spec) return whole;
      count++;
      return `${pre}${q}${next}${q}`;
    });
  }
  return { text: out, count };
}

/** Replace old batch ids by new ids (whole tokens only) in free text. */
export function replaceBatchIds(text, idMap) {
  let count = 0;
  const ids = [...idMap.keys()].sort((a, b) => b.length - a.length);
  if (!ids.length) return { text, count };
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(?<![\\w.-])(${ids.map(esc).join("|")})(?![\\w-]|\\.\\w)`, "g");
  const out = text.replace(re, (m, id) => { count++; return idMap.get(id); });
  return { text: out, count };
}

/** Rewrite folder and file of TAG_AREAS entries from the registry. `keep` codes are left as they are. */
export function updateTagAreas(text, registry, keep = new Set()) {
  let out = text;
  let count = 0;
  for (const r of registry) {
    if (keep.has(r.code)) continue;
    const re = new RegExp(`("${r.code}": \\{ folder: )"[^"]*"(, file: )"[^"]*"`);
    if (!re.test(out)) throw new Error(`tag code ${r.code} not found in _tags.mjs`);
    out = out.replace(re, (m, a, b) => {
      const next = `${a}"${r.folder}"${b}"${r.file}"`;
      if (next !== m) count++;
      return next;
    });
  }
  return { text: out, count };
}

const IMPORT_LINE = /^import \{([^}]*)\} from "(\.\/[^"]+)";\s*$/;
const BATCH_LINE = /^(\s*)registerBatch\("([^"]+)",\s*(\w+),\s*\{ displayName: "([^"]*)" \}\);\s*$/;
const HEADER_LINE = /^\/\/ ── (\S+) ─+\s*$/;

/**
 * Regenerate the import blocks and registerBatch lines of tests/quench/index.mjs.
 * `text` must already have its specifiers rewritten (they point at the new files).
 * batches: manifest batches. keepOldIds: set of old ids whose line (and import) stay as they are.
 * keepImportFiles: set of repo-relative files whose import lines stay verbatim.
 */
export function regenerateIndex(text, { batches, keepOldIds, keepImportFiles }) {
  const eol = detectEol(text);
  const lines = text.split(/\r?\n/);

  // 1. Import region: from the first header line to the line before the first non-import, non-header, non-blank line.
  const first = lines.findIndex(l => HEADER_LINE.test(l));
  if (first < 0) throw new Error("no folder header found in index.mjs");
  let end = first;
  while (end < lines.length && (HEADER_LINE.test(lines[end]) || IMPORT_LINE.test(lines[end]) || lines[end].trim() === "")) end++;
  const width = lines[first].length;
  const imports = []; // { file, names, raw }
  for (let i = first; i < end; i++) {
    const m = IMPORT_LINE.exec(lines[i]);
    if (!m) continue;
    const file = posix.normalize(posix.join(posix.dirname(INDEX_FILE), m[2]));
    imports.push({ file, names: m[1].trim(), raw: lines[i].trimEnd(), spec: m[2] });
  }
  const byFile = new Map();
  for (const imp of imports) {
    const cur = byFile.get(imp.file);
    if (cur) { cur.names += `, ${imp.names}`; cur.raw = null; } else byFile.set(imp.file, { ...imp });
  }
  const folders = new Map();
  for (const [file, imp] of byFile) {
    const rel = posix.relative(posix.dirname(INDEX_FILE), file);
    const folder = posix.dirname(rel);
    if (!folders.has(folder)) folders.set(folder, []);
    folders.get(folder).push({ rel, file, imp });
  }
  const block = [];
  for (const folder of [...folders.keys()].sort()) {
    if (block.length) block.push("");
    const head = `// ── ${folder} `;
    block.push(head + "─".repeat(Math.max(3, width - [...head].length)));
    const entries = folders.get(folder).sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
    for (const e of entries) {
      block.push(keepImportFiles.has(e.file) && e.imp.raw ? e.imp.raw : `import { ${e.imp.names} } from "./${e.rel}";`);
    }
  }
  block.push("");
  const importsCount = imports.length;
  const afterImports = lines.slice(0, first).concat(block, lines.slice(end));

  // 2. registerBatch lines.
  const byOld = new Map(batches.map(b => [b.oldId, b]));
  const seen = new Set();
  const parsed = [];
  afterImports.forEach((l, i) => {
    const m = BATCH_LINE.exec(l);
    if (m) parsed.push({ i, indent: m[1], oldId: m[2], fn: m[3], name: m[4] });
  });
  const rewritten = [];
  for (const p of parsed) {
    if (keepOldIds.has(p.oldId)) continue;
    const b = byOld.get(p.oldId);
    if (!b) throw new Error(`batch ${p.oldId} is in index.mjs but not in the manifest`);
    if (b.registerFn !== p.fn) throw new Error(`batch ${p.oldId}: index uses ${p.fn}, manifest says ${b.registerFn}`);
    seen.add(p.oldId);
    rewritten.push({ ...p, b });
  }
  for (const b of batches) {
    if (keepOldIds.has(b.oldId)) continue;
    if (!seen.has(b.oldId)) throw new Error(`manifest batch ${b.oldId} is not registered in index.mjs`);
  }
  const idW = Math.max(...rewritten.map(r => r.b.newId.length)) + 3; // quote, quote, comma
  const fnW = Math.max(...rewritten.map(r => r.fn.length)) + 1;
  for (const r of rewritten) {
    afterImports[r.i] = `${r.indent}registerBatch(${`"${r.b.newId}",`.padEnd(idW)} ${`${r.fn},`.padEnd(fnW)} { displayName: ${JSON.stringify(r.b.displayName)} });`;
  }
  return { text: afterImports.join(eol), importLines: importsCount, batchLines: rewritten.length, folders: [...folders.keys()].sort() };
}

// ---------------------------------------------------------------------------------------------
// Plan (reads the tree, computes every new text in memory, writes nothing)

const SKIP_DIRS = new Set(["node_modules", ".git", ".claude", "coverage", "packs"]);

function listCodeFiles(root, dir, out = []) {
  for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) listCodeFiles(root, rel, out); continue; }
    if (/\.(mjs|cjs|js)$/.test(e.name)) out.push(rel);
  }
  return out;
}

export function buildPlan({ root = ROOT, manifest }) {
  const abs = p => path.join(root, p);
  const exists = p => fs.existsSync(abs(p)) && fs.statSync(abs(p)).isFile();
  const splitSources = new Set((manifest.splits ?? []).map(s => s.from));
  const moveMap = buildMoveMap(manifest.files, splitSources);
  const problems = [];
  for (const [from, to] of moveMap) {
    if (!exists(from)) problems.push(`source missing: ${from}`);
    if (fs.existsSync(abs(to))) problems.push(`target exists: ${to}`);
  }
  const massOldIds = new Set();
  const massRegisterFns = new Set();
  for (const s of manifest.splits ?? []) for (const part of s.parts) for (const fn of part.registerFns) massRegisterFns.add(fn);
  for (const b of manifest.batches) if (massRegisterFns.has(b.registerFn)) massOldIds.add(b.oldId);
  const keepImportFiles = new Set(splitSources);

  const retire = new Set(RETIRE);
  const edits = new Map(); // newPath -> { oldPath, text, notes }
  const journal = [];
  let rewrites = 0;

  const scanned = [...listCodeFiles(root, "tests"), ...listCodeFiles(root, "tools")].filter(p => !retire.has(p));
  for (const oldPath of scanned) {
    if (oldPath === INDEX_FILE) continue;
    const newPath = moveMap.get(oldPath) ?? oldPath;
    const text = fs.readFileSync(abs(oldPath), "utf8");
    const r = rewriteSpecifiers(text, { oldPath, newPath, moveMap, exists });
    if (r.count) {
      edits.set(newPath, { oldPath, text: r.text });
      journal.push(`EDIT ${newPath} (${r.count} import rewrite${r.count === 1 ? "" : "s"})`);
      rewrites += r.count;
    }
  }

  // index.mjs: rewrite specifiers, then regenerate the import blocks and batch lines.
  const idxText = fs.readFileSync(abs(INDEX_FILE), "utf8");
  const idxRw = rewriteSpecifiers(idxText, { oldPath: INDEX_FILE, newPath: INDEX_FILE, moveMap, exists });
  rewrites += idxRw.count;
  const idx = regenerateIndex(idxRw.text, { batches: manifest.batches, keepOldIds: massOldIds, keepImportFiles });
  edits.set(INDEX_FILE, { oldPath: INDEX_FILE, text: idx.text });
  const idMap = new Map(manifest.batches.filter(b => !massOldIds.has(b.oldId) && b.oldId !== b.newId).map(b => [b.oldId, b.newId]));
  journal.push(`EDIT ${INDEX_FILE} (${idxRw.count} import rewrites, ${idx.importLines} import lines regrouped under ${idx.folders.length} folder headers, ${idx.batchLines} registerBatch lines)`);

  // _tags.mjs
  const tagsText = fs.readFileSync(abs(TAGS_FILE), "utf8");
  const tg = updateTagAreas(tagsText, manifest.registry, new Set([MASS_CODE]));
  edits.set(TAGS_FILE, { oldPath: TAGS_FILE, text: tg.text });
  journal.push(`EDIT ${TAGS_FILE} (${tg.count} TAG_AREAS entries)`);

  // batch ids named in run-quench.mjs and the workflow
  let idReplacements = 0;
  for (const f of ID_FILES) {
    if (!exists(f)) continue;
    const t = fs.readFileSync(abs(f), "utf8");
    const r = replaceBatchIds(t, idMap);
    if (r.count) {
      edits.set(f, { oldPath: f, text: r.text });
      journal.push(`EDIT ${f} (${r.count} batch id${r.count === 1 ? "" : "s"})`);
      idReplacements += r.count;
    }
  }

  const moveLines = [...moveMap].map(([a, b]) => `MOVE ${a} -> ${b}`);
  const retireLines = RETIRE.filter(exists).map(p => `DELETE ${p}`);
  const batchLines = manifest.batches.filter(b => !massOldIds.has(b.oldId) && (b.oldId !== b.newId)).map(b => `BATCH ${b.oldId} -> ${b.newId}`);
  const journalText = [...moveLines, ...journal.sort(), ...retireLines, ...batchLines].join("\n") + "\n";
  return {
    problems, moveMap, edits, journalText, retire: RETIRE.filter(exists),
    totals: { moved: moveMap.size, importRewrites: rewrites, batchesRenamed: batchLines.length, tagEntries: tg.count, idReplacements, retired: retireLines.length },
  };
}

export function applyPlan(plan, root = ROOT) {
  const abs = p => path.join(root, p);
  if (plan.problems.length) throw new Error(`plan has problems:\n${plan.problems.join("\n")}`);
  const sourceDirs = new Set();
  for (const [from, to] of plan.moveMap) {
    fs.mkdirSync(path.dirname(abs(to)), { recursive: true });
    fs.renameSync(abs(from), abs(to));
    sourceDirs.add(path.dirname(from));
  }
  for (const [newPath, e] of plan.edits) fs.writeFileSync(abs(newPath), e.text);
  for (const p of plan.retire) fs.rmSync(abs(p));
  // remove source folders only when empty
  for (const d of [...sourceDirs].sort((a, b) => b.length - a.length)) {
    try { if (fs.readdirSync(abs(d)).length === 0) fs.rmdirSync(abs(d)); } catch { /* ignore */ }
  }
  fs.writeFileSync(abs(MOVES_FILE), plan.journalText);
}

export function run(mode, { root = ROOT, log = console.log } = {}) {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, MANIFEST_FILE), "utf8"));
  const plan = buildPlan({ root, manifest });
  for (const l of plan.journalText.split("\n").filter(Boolean)) log(l);
  log("");
  log(`totals: ${JSON.stringify(plan.totals)}`);
  if (plan.problems.length) { for (const p of plan.problems) log(`PROBLEM ${p}`); return 1; }
  if (mode === "dry-run") { log("dry-run: nothing was changed."); return 0; }
  applyPlan(plan, root);
  log(`applied. ${MOVES_FILE} was written.`);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const mode = process.argv[2] ?? "";
  if (!["dry-run", "apply"].includes(mode)) {
    console.error("usage: node tools/ci/quench-relayout.mjs dry-run|apply");
    process.exit(2);
  }
  process.exit(run(mode));
}
