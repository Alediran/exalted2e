// tools/ci/quench-reorg.mjs
// One-shot tool for Phase 2 of the Quench reorganization: move the Quench test files into
// feature folders, fix their imports, retag every it() title as AREA-FEATURE-NN, regroup
// tests/quench/index.mjs, and write docs/quench-tag-map.md.
//
//   node tools/ci/quench-reorg.mjs snapshot             save the (batch id, register function) list
//   node tools/ci/quench-reorg.mjs dry-run              print everything, write nothing
//   node tools/ci/quench-reorg.mjs apply                do it (refuses to run twice)
//   Options for dry-run and apply: --keep-batch-order   keep the registerBatch calls in the old order
//
// The plan (every new file text, every change) is built in memory first. Nothing is written
// unless the whole plan is valid. It uses plain fs rename and write: no git command.
// The pure functions are exported and unit-tested in tests/ci/quench-reorg.test.mjs.
// All pure functions take and return text with LF line endings. The planner converts each
// file from its own line ending (the repo uses CRLF) and converts back when it writes.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseQuenchFile, listQuenchFiles, scanQuench, QUENCH_DIR } from "./quench-tags.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const MANIFEST_FILE = "tools/ci/quench-reorg-manifest.json";
export const TAG_MAP_FILE = "docs/quench-tag-map.md";
export const MOVES_FILE = "docs/quench-reorg-moves.txt";
export const BATCHES_FILE = "docs/quench-batches-before.json";
export const APPLIED_MARKER = "<!-- quench-reorg: applied -->";
/** AREA-FEATURE (without the NN counter). */
export const CODE_FORMAT = /^[A-Z][A-Z0-9]*-[A-Z][A-Z0-9]*$/;

// ── line endings ─────────────────────────────────────────────────────────────

export const toLf = text => text.replace(/\r\n/g, "\n");
export const detectEol = text => (text.includes("\r\n") ? "\r\n" : "\n");
export const withEol = (lfText, eol) => (eol === "\n" ? lfText : lfText.replace(/\n/g, eol));

function assertLf(text, who) {
  if (text.includes("\r")) throw new Error(`${who}: the text must use LF line endings`);
}

const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const q = rel => `${QUENCH_DIR}/${rel}`;

// ── imports ──────────────────────────────────────────────────────────────────

const IMPORT_RE = /^import\s+(?:([^;"']*?)\s*from\s*)?(["'])([^"']+)\2;?[ \t]*$/gm;

/**
 * Find the static import statements (also the ones that span several lines).
 * @returns {{start:number,end:number,text:string,spec:string,names:{imported:string,local:string}[],hasDefault:boolean}[]}
 */
export function parseImports(text) {
  assertLf(text, "parseImports");
  const out = [];
  for (const m of text.matchAll(IMPORT_RE)) {
    const clause = (m[1] ?? "").trim();
    const named = /^\{([\s\S]*)\}$/.exec(clause);
    const names = named
      ? named[1].split(",").map(s => s.trim()).filter(Boolean).map(s => {
        const [imported, local] = s.split(/\s+as\s+/);
        return { imported: imported.trim(), local: (local ?? imported).trim() };
      })
      : [];
    out.push({ start: m.index, end: m.index + m[0].length, text: m[0], spec: m[3], names, hasDefault: Boolean(clause) && !named });
  }
  return out;
}

/** The text with every static import statement blanked out (same length is not kept). */
export function stripImports(text) {
  let out = text;
  for (const imp of parseImports(text).reverse()) out = out.slice(0, imp.start) + out.slice(imp.end);
  return out;
}

/** True when `name` appears in `body` as a word (not as a property such as `x.name`). */
export function usesName(body, name) {
  return new RegExp(`(?<![\\w$.])${escapeRe(name)}(?![\\w$])`).test(body);
}

const SPEC_RE = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)(["'`])(\.{1,2}\/[^"'`\n]*)\2/g;

/**
 * Rewrite every relative import path (static and dynamic) of a file that moves.
 * @param {string} text      file text (LF)
 * @param {string} fromPath  old repo path of the file, e.g. "tests/quench/combat/x.mjs"
 * @param {string} toPath    new repo path
 * @param {Record<string,string>} moves  old repo path -> new repo path of other files that move
 */
export function rewriteRelativeImports(text, fromPath, toPath, moves = {}) {
  assertLf(text, "rewriteRelativeImports");
  const changes = [];
  const out = text.replace(SPEC_RE, (whole, lead, quote, spec) => {
    const target = path.posix.normalize(path.posix.join(path.posix.dirname(fromPath), spec));
    const moved = moves[target] ?? target;
    let next = path.posix.relative(path.posix.dirname(toPath), moved);
    if (!next.startsWith(".")) next = `./${next}`;
    if (next === spec) return whole;
    changes.push({ from: spec, to: next });
    return `${lead}${quote}${next}${quote}`;
  });
  return { text: out, changes };
}

/** Change the "// tests/quench/old/path.mjs" self reference in a comment. */
export function retargetSelfPath(text, oldPath, newPath) {
  return oldPath === newPath ? text : text.split(oldPath).join(newPath);
}

/** Remove the named imports in `names`. They must not be used in the rest of the text. */
export function dropImportNames(text, names) {
  assertLf(text, "dropImportNames");
  let out = text;
  for (const imp of parseImports(text).reverse()) {
    const keep = imp.names.filter(n => !names.includes(n.local));
    if (keep.length === imp.names.length) continue;
    const rest = out.slice(0, imp.start) + out.slice(imp.end);
    for (const n of imp.names.filter(x => names.includes(x.local))) {
      if (usesName(stripImports(rest), n.local)) throw new Error(`dropImportNames: ${n.local} is still used`);
    }
    if (!keep.length) {
      const after = out[imp.end] === "\n" ? imp.end + 1 : imp.end;
      out = out.slice(0, imp.start) + out.slice(after);
    } else {
      const list = keep.map(n => (n.imported === n.local ? n.imported : `${n.imported} as ${n.local}`)).join(", ");
      out = out.slice(0, imp.start) + `import { ${list} } from "${imp.spec}";` + out.slice(imp.end);
    }
  }
  return out;
}

// ── tags ─────────────────────────────────────────────────────────────────────

const IT_OPEN = /(\bit(?:\.(?:skip|only))?\(\s*["'`])/;
const IT_OPEN_TAGGED = /(\bit(?:\.(?:skip|only))?\(\s*["'`]\s*)\[[^\]]*\]/;
const NEXT_OPEN = /^(\s*["'`])/;
const NEXT_OPEN_TAGGED = /^(\s*["'`]\s*)\[[^\]]*\]/;

/**
 * Give every it() title in the text the tag `${code}-NN`, numbered in file order.
 * An old tag is replaced; an untagged title gets "[TAG] " in front. Only the title text changes.
 * @returns {{text:string, changes:{line:number, oldTag:string|null, newTag:string}[]}}
 */
export function assignTags(text, code, { startAt = 1 } = {}) {
  assertLf(text, "assignTags");
  const entries = parseQuenchFile(text, "x");
  const lines = text.split("\n");
  const changes = [];
  entries.forEach((e, i) => {
    const newTag = `${code}-${String(startAt + i).padStart(2, "0")}`;
    let n = e.line - 1;
    const sameLine = IT_OPEN.test(lines[n]);
    const re = sameLine
      ? (e.tag === null ? IT_OPEN : IT_OPEN_TAGGED)
      : (e.tag === null ? NEXT_OPEN : NEXT_OPEN_TAGGED);
    if (!sameLine) n += 1;
    if (!re.test(lines[n])) throw new Error(`assignTags: cannot find the title start on line ${n + 1}`);
    lines[n] = lines[n].replace(re, (_whole, lead) => (e.tag === null ? `${lead}[${newTag}] ` : `${lead}[${newTag}]`));
    changes.push({ line: e.line, oldTag: e.tag, newTag });
  });
  const out = lines.join("\n");
  const check = parseQuenchFile(out, "x").map(e => e.tag);
  const want = changes.map(c => c.newTag);
  if (JSON.stringify(check) !== JSON.stringify(want)) throw new Error("assignTags: the new tags do not read back as expected");
  return { text: out, changes };
}

const DESCRIBE_PREFIX = /^(\s*describe(?:\.(?:skip|only))?\(\s*["'`])\[([A-Z]+\d+-\d+)\]\s*/;

/** Remove an old "[P5-289] " prefix from describe() titles. */
export function stripDescribeTagPrefixes(text) {
  assertLf(text, "stripDescribeTagPrefixes");
  const changes = [];
  const lines = text.split("\n").map((line, i) => {
    const m = DESCRIBE_PREFIX.exec(line);
    if (!m) return line;
    changes.push({ line: i + 1, prefix: m[2] });
    return line.replace(DESCRIBE_PREFIX, (_w, lead) => lead);
  });
  return { text: lines.join("\n"), changes };
}

// ── splitting a file ─────────────────────────────────────────────────────────

/**
 * Find the describe() blocks that sit directly inside a register function (two spaces
 * of indent). A block ends at the next line that is exactly "  });".
 * @returns {{title:string, start:number, end:number}[]}  0-based line numbers, end inclusive
 */
export function findDescribeBlocks(text) {
  assertLf(text, "findDescribeBlocks");
  const lines = text.split("\n");
  const blocks = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^ {2}describe\((["'`])(.*)\1,\s*(?:async\s*)?\(\)\s*=>\s*\{\s*$/.exec(lines[i]);
    if (!m) continue;
    let end = -1;
    for (let j = i + 1; j < lines.length; j++) {
      if (lines[j] === "  });") { end = j; break; }
      if (/^ {2}\S/.test(lines[j])) throw new Error(`findDescribeBlocks: line ${j + 1} has code at indent 2 inside "${m[2]}"`);
    }
    if (end < 0) throw new Error(`findDescribeBlocks: no end for "${m[2]}"`);
    blocks.push({ title: m[2], start: i, end });
    i = end;
  }
  return blocks;
}

const CONTEXT_LINE = /^ {2}const \{[^}]*\} = context;$/;

/**
 * Build one new file from some describe() blocks of an old file. Each block becomes
 * `export function <fn>(context) { <destructure line> <block text> }`. The block text is
 * copied as it is. The import list keeps only the names the blocks use.
 * The text is in the coordinates of the OLD file (import paths are relative to it).
 */
export function buildSplitFile({ srcLf, from, to, blocks, helperExports, helperSpec }) {
  assertLf(srcLf, "buildSplitFile");
  const found = findDescribeBlocks(srcLf);
  const lines = srcLf.split("\n");
  const destructure = lines.find(l => CONTEXT_LINE.test(l));
  if (!destructure) throw new Error(`buildSplitFile: no "const { ... } = context;" line in ${from}`);
  const bodies = [];
  const ranges = [];
  const parts = [];
  for (const b of blocks) {
    const hits = found.filter(f => f.title === b.describe);
    if (hits.length !== 1) throw new Error(`buildSplitFile: describe "${b.describe}" found ${hits.length} time(s) in ${from}`);
    const h = hits[0];
    const block = lines.slice(h.start, h.end + 1).join("\n");
    bodies.push(block);
    ranges.push({ startLine: h.start + 1, endLine: h.end + 1 });
    parts.push(`export function ${b.fn}(context) {\n${destructure}\n\n${block}\n}\n`);
  }
  const body = bodies.join("\n");
  const importLines = [];
  for (const imp of parseImports(srcLf)) {
    if (imp.hasDefault) throw new Error(`buildSplitFile: default import in ${from} is not supported`);
    const used = imp.names.filter(n => usesName(body, n.local));
    if (!used.length) continue;
    const list = used.map(n => (n.imported === n.local ? n.imported : `${n.imported} as ${n.local}`)).join(", ");
    importLines.push(`import { ${list} } from "${imp.spec}";`);
  }
  const helperUsed = helperExports.filter(n => usesName(body, n));
  if (helperUsed.length) importLines.push(`import { ${helperUsed.join(", ")} } from "${helperSpec}";`);
  const header = [
    `// tests/quench/${to}`,
    `// Moved out of tests/quench/${from} by the Quench reorganization (Phase 2).`,
    "// Each describe() block is an exported function. chat-cards/bugfix-batch.mjs calls them in the old order.",
  ].join("\n");
  const text = `${header}\n${importLines.join("\n")}\n\n${parts.join("\n")}`;
  return { text, ranges };
}

/**
 * Build the shared helper module from the helper functions that sit between the imports
 * and the register function of the old file. The function bodies are copied as they are
 * (an `export ` is added in front).
 */
export function buildSharedHelper({ srcLf, to, from, importLines, exports }) {
  assertLf(srcLf, "buildSharedHelper");
  const imports = parseImports(srcLf);
  const lastEnd = Math.max(...imports.map(i => i.end));
  const regIdx = srcLf.search(/^export function register\w+\(/m);
  if (regIdx < 0 || regIdx < lastEnd) throw new Error(`buildSharedHelper: no register function after the imports in ${from}`);
  let region = srcLf.slice(lastEnd, regIdx).trim();
  for (const name of exports) {
    const re = new RegExp(`^(async function ${name}\\b|function ${name}\\b|const ${name}\\b)`, "m");
    if (!re.test(region)) throw new Error(`buildSharedHelper: ${name} is not defined in ${from}`);
    region = region.replace(re, m => `export ${m}`);
  }
  const defined = [...region.matchAll(/^(?:export )?(?:async function|function|const|let|var)\s+(\w+)/gm)].map(m => m[1]);
  const extra = defined.filter(n => !exports.includes(n));
  if (extra.length) throw new Error(`buildSharedHelper: ${from} has other top-level code (${extra.join(", ")})`);
  const header = [
    `// tests/quench/${to}`,
    `// Helpers shared by the chat-card Quench files. Moved out of tests/quench/${from}`,
    "// without changes (Quench reorganization, Phase 2).",
  ].join("\n");
  return `${header}\n${importLines.join("\n")}\n\n${region}\n`;
}

/** The register function that calls the describe functions of the split file, in the old order. */
export function buildAggregator({ to, register, order, fnToFile }) {
  const dir = path.posix.dirname(to);
  const byFile = new Map();
  for (const fn of order) {
    const file = fnToFile.get(fn);
    if (!file) throw new Error(`buildAggregator: no file for ${fn}`);
    if (!byFile.has(file)) byFile.set(file, []);
    byFile.get(file).push(fn);
  }
  const importLines = [...byFile].map(([file, fns]) => {
    let spec = path.posix.relative(dir, file);
    if (!spec.startsWith(".")) spec = `./${spec}`;
    return `import { ${fns.join(", ")} } from "${spec}";`;
  });
  return [
    `// tests/quench/${to}`,
    "// Batch entry for the chat-card bug-fix tests. It holds no tests: it calls the describe",
    "// functions of the files below in the same order the old single file ran them.",
    ...importLines,
    "",
    `export function ${register}(context) {`,
    ...order.map(fn => `  ${fn}(context);`),
    "}",
    "",
  ].join("\n");
}

/** Text from the line that holds `marker` to the end, and the text before it. */
export function cutAtMarker(srcLf, marker) {
  assertLf(srcLf, "cutAtMarker");
  const i = srcLf.indexOf(marker);
  if (i < 0) throw new Error(`cutAtMarker: marker not found: ${marker}`);
  const lineStart = srcLf.lastIndexOf("\n", i) + 1;
  const markerLine = (srcLf.slice(0, lineStart).match(/\n/g) ?? []).length + 1;
  return {
    before: `${srcLf.slice(0, lineStart).trimEnd()}\n`,
    after: `${srcLf.slice(lineStart).trimEnd()}\n`,
    markerLine,
  };
}

// ── index.mjs ────────────────────────────────────────────────────────────────

/** Every registerBatch("id", fn, ...) call of index.mjs, in order. */
export function extractBatches(indexText) {
  return [...toLf(indexText).matchAll(/^\s*registerBatch\(\s*"([^"]+)"\s*,\s*(\w+)/gm)].map(m => ({ id: m[1], fn: m[2] }));
}

const batchKey = b => `${b.id}|${b.fn}`;

/** Same set of (batch id, register function) pairs? Returns the differences. */
export function compareBatches(before, after) {
  const a = new Set(before.map(batchKey));
  const b = new Set(after.map(batchKey));
  return {
    missing: [...a].filter(k => !b.has(k)).sort(),
    added: [...b].filter(k => !a.has(k)).sort(),
    sameCount: before.length === after.length,
  };
}

const folderOf = file => file.split("/")[0];

/**
 * Regroup the imports and the registerBatch calls of index.mjs by area folder.
 * Batch ids and register function names are not touched.
 * @param {string} indexLf
 * @param {Map<string,string>} fnToFile  register function -> new file path under tests/quench
 * @param {Map<string,string[]>} fileRegisters  new file path -> its register functions, in order
 */
export function regroupIndex(indexLf, fnToFile, fileRegisters, { keepOrder = false } = {}) {
  assertLf(indexLf, "regroupIndex");
  const testImports = parseImports(indexLf).filter(i => i.spec.startsWith("./") && !i.spec.startsWith("./_helpers/"));
  if (!testImports.length) throw new Error("regroupIndex: no test imports found");
  for (let k = 1; k < testImports.length; k++) {
    const gap = indexLf.slice(testImports[k - 1].end, testImports[k].start);
    if (gap.trim()) throw new Error(`regroupIndex: unexpected code between imports: ${gap.trim().slice(0, 60)}`);
  }
  const impStart = testImports[0].start;
  const impEnd = testImports.at(-1).end;

  const lines = indexLf.split("\n");
  const batchIdx = lines.map((l, i) => (/^ {2}registerBatch\("/.test(l) ? i : -1)).filter(i => i >= 0);
  if (!batchIdx.length) throw new Error("regroupIndex: no registerBatch calls found");
  for (let k = 1; k < batchIdx.length; k++) {
    if (batchIdx[k] !== batchIdx[k - 1] + 1) throw new Error(`regroupIndex: registerBatch calls are not contiguous at line ${batchIdx[k] + 1}`);
  }
  const batchLines = batchIdx.map(i => lines[i]);

  // imports
  const files = [...new Set([...fileRegisters.keys()])].sort();
  const folders = [...new Set(files.map(folderOf))].sort();
  const impBlocks = folders.map(folder => {
    const rows = files.filter(f => folderOf(f) === folder).map(f => {
      const fns = fileRegisters.get(f);
      return `import { ${fns.join(", ")} } from "./${f}";`;
    });
    return [`// ── ${folder} ${"─".repeat(Math.max(3, 56 - folder.length))}`, ...rows].join("\n");
  });
  const importText = impBlocks.join("\n\n");

  // registerBatch calls
  const calls = batchLines.map(l => {
    const m = /^ {2}registerBatch\("([^"]+)",\s*(\w+)/.exec(l);
    const file = fnToFile.get(m[2]);
    if (!file) throw new Error(`regroupIndex: no target file for ${m[2]}`);
    return { line: l, folder: folderOf(file) };
  });
  let batchText;
  if (keepOrder) {
    batchText = calls.map(c => c.line).join("\n");
  } else {
    batchText = folders
      .map(folder => {
        const mine = calls.filter(c => c.folder === folder);
        if (!mine.length) return null;
        return [`  // ── ${folder} ${"─".repeat(Math.max(3, 56 - folder.length))}`, ...mine.map(c => c.line)].join("\n");
      })
      .filter(Boolean)
      .join("\n\n");
  }

  const head = indexLf.slice(0, impStart);
  const afterBatches = lines.slice(batchIdx.at(-1) + 1).join("\n");
  const beforeBatches = lines.slice(0, batchIdx[0]).join("\n");
  const text = `${head}${importText}\n${beforeBatches.slice(impEnd)}\n${batchText}\n${afterBatches}`;
  return { text, folders };
}

// ── manifest ─────────────────────────────────────────────────────────────────

function kindOf(t) {
  if (t.blocks) return "split";
  if (t.cutBefore) return "cut";
  if (t.append) return "merge";
  return "plain";
}

/**
 * Check the manifest against the tree. Returns a list of error strings (empty = valid).
 * @param {object} manifest
 * @param {{exists:(p:string)=>boolean, indexText:string, testFiles:string[], registry?:object}} io
 *   testFiles: repo paths of the Quench test files that exist now (not index.mjs, not _helpers)
 */
export function validateManifest(manifest, io) {
  const errors = [];
  const err = m => errors.push(m);
  if (manifest?.version !== 1) err("manifest.version must be 1");
  const targets = manifest?.targets;
  if (!Array.isArray(targets) || !targets.length) { err("manifest.targets must be a non-empty list"); return errors; }

  const toPaths = [];
  const sources = new Set();
  const codes = new Set();
  const fns = [];
  for (const t of targets) {
    const label = t.to ?? "(no to)";
    if (!t.to || !t.to.endsWith(".mjs")) err(`${label}: "to" must be a .mjs path`);
    if (!t.from) err(`${label}: "from" is missing`);
    if (!CODE_FORMAT.test(t.code ?? "")) err(`${label}: code "${t.code}" is not AREA-FEATURE`);
    if (codes.has(t.code)) err(`${label}: code ${t.code} is used twice`);
    codes.add(t.code);
    toPaths.push(t.to);
    for (const src of [t.from, t.append?.from]) {
      if (!src) continue;
      sources.add(q(src));
      if (!io.exists(q(src))) err(`${label}: source ${src} does not exist`);
    }
    const kinds = ["blocks", "cutBefore", "append"].filter(k => t[k]);
    if (kinds.length > 1) err(`${label}: use only one of blocks, cutBefore, append`);
    if (t.blocks) {
      if (t.registers?.length) err(`${label}: a split target has no registers`);
      for (const b of t.blocks) if (!b.describe || !b.fn) err(`${label}: every block needs describe and fn`);
    } else if (!t.registers?.length) {
      err(`${label}: "registers" is missing`);
    }
    fns.push(...(t.registers ?? []));
  }
  const dupTo = toPaths.filter((p, i) => toPaths.indexOf(p) !== i);
  if (dupTo.length) err(`targets are not unique: ${[...new Set(dupTo)].join(", ")}`);

  const agg = manifest.aggregator;
  const helper = manifest.sharedHelper;
  const blockFns = targets.flatMap(t => (t.blocks ?? []).map(b => b.fn));
  if (blockFns.length) {
    if (!agg) err("manifest.aggregator is missing but some target has blocks");
    else {
      const o = agg.order ?? [];
      if (JSON.stringify([...o].sort()) !== JSON.stringify([...blockFns].sort())) err("aggregator.order must list every block function exactly once");
      if (toPaths.includes(agg.to)) err(`aggregator.to ${agg.to} is also a target`);
      fns.push(agg.register);
      sources.add(q(agg.from));
    }
    if (!helper) err("manifest.sharedHelper is missing but some target has blocks");
    else if (toPaths.includes(helper.to) || helper.to === agg?.to) err(`sharedHelper.to ${helper.to} is not unique`);
  }
  const allTo = [...toPaths, agg?.to, helper?.to].filter(Boolean);
  for (const p of allTo) {
    if (io.exists(q(p)) && !targets.some(t => t.to === p && t.from === p)) err(`${p} already exists and is not the source of its own move`);
  }

  // every source file with tests is used
  for (const f of io.testFiles) {
    if (!sources.has(f)) err(`${f} is not in the manifest`);
  }

  // register functions: exactly the ones index.mjs registers
  const inIndex = extractBatches(io.indexText).map(b => b.fn);
  const dupFn = fns.filter((f, i) => fns.indexOf(f) !== i);
  if (dupFn.length) err(`register functions listed twice: ${dupFn.join(", ")}`);
  for (const f of inIndex) if (!fns.includes(f)) err(`index.mjs registers ${f} but the manifest does not list it`);
  for (const f of fns) if (!inIndex.includes(f)) err(`the manifest lists ${f} but index.mjs does not register it`);

  // registry (tests/quench/_tags.mjs)
  if (io.registry) {
    for (const t of targets) {
      const r = Object.hasOwn(io.registry, t.code) ? io.registry[t.code] : null;
      if (!r) { err(`${t.code} is not in TAG_AREAS`); continue; }
      if (`${r.folder}/${r.file}` !== t.to) err(`${t.code}: registry says ${r.folder}/${r.file}, manifest says ${t.to}`);
    }
    for (const code of Object.keys(io.registry)) {
      if (!codes.has(code)) err(`TAG_AREAS has ${code} but the manifest has no target for it`);
    }
  }
  return errors;
}

// ── body check ───────────────────────────────────────────────────────────────

/**
 * Lines of a file with everything the reorganization is allowed to change taken out:
 * imports, comment lines, the tag text of it() titles, describe tag prefixes, `export `,
 * register and describe function heads, `}` at column 0, and the context destructuring.
 * What is left is the test code. The plan compares these lists before and after.
 */
export function normalizeForBodyCheck(text) {
  assertLf(text, "normalizeForBodyCheck");
  const lines = stripImports(text).split("\n");
  const out = [];
  for (const raw of lines) {
    if (raw === "}") continue;
    let line = raw.trim();
    if (!line || line.startsWith("//")) continue;
    line = line.replace(/^export\s+/, "");
    if (/^(?:async\s+)?function\s+(?:register|describe)\w*\(\s*context\s*\)\s*\{$/.test(line)) continue;
    if (/^const\s*\{[^}]*\}\s*=\s*context;$/.test(line)) continue;
    if (/^describe\w+\(context\);$/.test(line)) continue;
    line = line.replace(/(\bit(?:\.(?:skip|only))?\(\s*["'`])\s*\[[^\]]*\]\s*/, "$1");
    line = line.replace(/(\bdescribe(?:\.(?:skip|only))?\(\s*["'`])\s*\[[A-Z]+\d+-\d+\]\s*/, "$1");
    line = line.replace(/(\bimport\s*\(\s*["'`])(?:\.{1,2}\/)+/g, "$1");
    out.push(line);
  }
  return out;
}

/** Compare two line lists as multisets. Returns { equal, onlyBefore, onlyAfter }. */
export function compareLineSets(before, after) {
  const count = list => list.reduce((m, l) => m.set(l, (m.get(l) ?? 0) + 1), new Map());
  const a = count(before);
  const b = count(after);
  const onlyBefore = [];
  const onlyAfter = [];
  for (const [l, n] of a) for (let k = 0; k < n - (b.get(l) ?? 0); k++) onlyBefore.push(l);
  for (const [l, n] of b) for (let k = 0; k < n - (a.get(l) ?? 0); k++) onlyAfter.push(l);
  return { equal: !onlyBefore.length && !onlyAfter.length, onlyBefore, onlyAfter };
}

// ── tag map ──────────────────────────────────────────────────────────────────

/** The text of docs/quench-tag-map.md. */
export function renderTagMap(rows, stats) {
  const out = [
    "# Quench tag map",
    "",
    APPLIED_MARKER,
    "",
    "Written by `node tools/ci/quench-reorg.mjs apply`. One line per test: the old tag and place, the new tag and place.",
    "Old places are the files as they were before the move. Search this file for an old tag such as `CB-GP-1` or `58`.",
    "A test with no old tag shows `-`. A mass-combat test whose old tag was on its describe() shows it as `P5-289 (describe)`.",
    "",
    `Tests: ${stats.tests}. Files: ${stats.files}. Describe prefixes removed: ${stats.describePrefixes}.`,
    "",
    "| Old tag | Old place | New tag | New place |",
    "|---|---|---|---|",
  ];
  for (const r of rows) {
    out.push(`| ${r.oldTag} | ${r.oldFile}:${r.oldLine} | ${r.newTag} | ${r.newFile}:${r.newLine} |`);
  }
  out.push("");
  return out.join("\n");
}

// ── the plan ─────────────────────────────────────────────────────────────────

/**
 * Compute everything in memory. No file is read or written except through `io`.
 * @param {object} manifest
 * @param {{read:(p:string)=>string, exists:(p:string)=>boolean, testFiles:string[], registry?:object}} io
 * @param {{keepOrder?:boolean}} [opts]
 * @returns {{errors:string[]}|{errors:[], files:{path:string,text:string,rename?:string}[], removals:string[], ...}}
 */
export function planReorg(manifest, io, opts = {}) {
  const indexPath = q("index.mjs");
  const indexSrc = io.read(indexPath);
  const errors = validateManifest(manifest, { ...io, indexText: toLf(indexSrc) });
  if (errors.length) return { errors };

  const eols = new Map();
  const readLf = p => {
    const t = io.read(p);
    if (!eols.has(p)) eols.set(p, detectEol(t));
    return toLf(t);
  };

  const moves = {};
  for (const t of manifest.targets) {
    if (kindOf(t) === "plain" && t.from !== t.to) moves[q(t.from)] = q(t.to);
  }

  const helperExports = manifest.sharedHelper?.exports ?? [];
  const built = [];
  const tagRows = [];
  const importChanges = [];
  const describeStrips = [];
  const tagStats = [];
  const sourceTexts = new Map();

  const src = p => {
    if (!sourceTexts.has(p)) sourceTexts.set(p, readLf(p));
    return sourceTexts.get(p);
  };

  for (const t of manifest.targets) {
    const fromPath = q(t.from);
    const toPath = q(t.to);
    const kind = kindOf(t);
    const srcLf = src(fromPath);
    const srcEntries = parseQuenchFile(srcLf, fromPath);
    let text;
    let oldEntries;
    if (kind === "split") {
      const helperSpec = path.posix.relative(path.posix.dirname(t.from), manifest.sharedHelper.to);
      const r = buildSplitFile({ srcLf, from: t.from, to: t.to, blocks: t.blocks, helperExports, helperSpec: helperSpec.startsWith(".") ? helperSpec : `./${helperSpec}` });
      text = r.text;
      oldEntries = r.ranges.flatMap(g => srcEntries.filter(e => e.line >= g.startLine && e.line <= g.endLine));
    } else if (kind === "cut") {
      const cut = cutAtMarker(srcLf, t.cutBefore);
      text = cut.before;
      oldEntries = srcEntries.filter(e => e.line < cut.markerLine);
    } else if (kind === "merge") {
      const appendPath = q(t.append.from);
      const otherLf = src(appendPath);
      const cut = cutAtMarker(otherLf, t.append.cutFrom);
      const need = parseImports(otherLf).flatMap(i => i.names).filter(n => usesName(stripImports(cut.after), n.local)).map(n => n.local);
      const have = parseImports(srcLf).flatMap(i => i.names.map(n => n.local));
      const lacking = need.filter(n => !have.includes(n));
      if (lacking.length) return { errors: [`${t.to}: the appended part uses ${lacking.join(", ")} but the target does not import it`] };
      text = `${srcLf.trimEnd()}\n\n${cut.after}`;
      oldEntries = [
        ...srcEntries,
        ...parseQuenchFile(otherLf, appendPath).filter(e => e.line >= cut.markerLine),
      ];
    } else {
      text = srcLf;
      oldEntries = srcEntries;
    }
    if (kind === "cut" && t.dropImports?.length) text = dropImportNames(text, t.dropImports);
    if (kind !== "split") text = retargetSelfPath(text, fromPath, toPath);
    const rw = rewriteRelativeImports(text, fromPath, toPath, moves);
    text = rw.text;
    for (const c of rw.changes) importChanges.push({ file: t.to, ...c });
    const strip = stripDescribeTagPrefixes(text);
    text = strip.text;
    for (const c of strip.changes) describeStrips.push({ file: t.to, ...c });
    const tagged = assignTags(text, t.code);
    text = tagged.text;
    const newEntries = parseQuenchFile(text, toPath);
    if (newEntries.length !== oldEntries.length) {
      return { errors: [`${t.to}: ${newEntries.length} tests after the move but ${oldEntries.length} before`] };
    }
    oldEntries.forEach((e, i) => {
      let oldTag = e.tag ?? "-";
      if (e.tag === null) {
        const d = e.describePath.map(x => /^\[([A-Z]+\d+-\d+)\]/.exec(x)).filter(Boolean).at(-1);
        if (d) oldTag = `${d[1]} (describe)`;
      }
      tagRows.push({ oldTag, oldFile: e.file, oldLine: e.line, newTag: newEntries[i].tag, newFile: toPath, newLine: newEntries[i].line });
    });
    tagStats.push({ file: t.to, code: t.code, tests: newEntries.length });
    built.push({ path: toPath, text, eol: eols.get(fromPath), from: [fromPath, t.append ? q(t.append.from) : null].filter(Boolean), kind });
  }

  const extra = [];
  if (manifest.sharedHelper) {
    const h = manifest.sharedHelper;
    const text = buildSharedHelper({ srcLf: src(q(h.from)), to: h.to, from: h.from, importLines: h.importLines, exports: h.exports });
    extra.push({ path: q(h.to), text, eol: eols.get(q(h.from)), from: [], kind: "helper" });
  }
  if (manifest.aggregator) {
    const a = manifest.aggregator;
    const fnToFile = new Map(manifest.targets.flatMap(t => (t.blocks ?? []).map(b => [b.fn, t.to])));
    const text = buildAggregator({ to: a.to, register: a.register, order: a.order, fnToFile });
    extra.push({ path: q(a.to), text, eol: eols.get(q(a.from)), from: [], kind: "aggregator" });
  }

  // body check
  const before = [...sourceTexts.values()].flatMap(normalizeForBodyCheck);
  const after = [...built, ...extra].flatMap(f => normalizeForBodyCheck(f.text));
  const body = compareLineSets(before, after);
  if (!body.equal) {
    const show = l => l.slice(0, 100);
    return {
      errors: [
        "body check failed: the test code differs after the move",
        ...body.onlyBefore.slice(0, 10).map(l => `  only before: ${show(l)}`),
        ...body.onlyAfter.slice(0, 10).map(l => `  only after:  ${show(l)}`),
      ],
    };
  }

  // index.mjs
  const fnToFile = new Map();
  const fileRegisters = new Map();
  for (const t of manifest.targets) {
    for (const fn of t.registers ?? []) fnToFile.set(fn, t.to);
    if (t.registers?.length) fileRegisters.set(t.to, t.registers);
  }
  if (manifest.aggregator) {
    fnToFile.set(manifest.aggregator.register, manifest.aggregator.to);
    fileRegisters.set(manifest.aggregator.to, [manifest.aggregator.register]);
  }
  const indexLf = toLf(indexSrc);
  const regrouped = regroupIndex(indexLf, fnToFile, fileRegisters, { keepOrder: opts.keepOrder });
  const batchDiff = compareBatches(extractBatches(indexLf), extractBatches(regrouped.text));
  if (batchDiff.missing.length || batchDiff.added.length || !batchDiff.sameCount) {
    return { errors: ["index.mjs: the batch list changed", ...batchDiff.missing.map(x => `  missing ${x}`), ...batchDiff.added.map(x => `  added ${x}`)] };
  }
  // how many registerBatch calls end up at a different place in the list
  const orderBefore = extractBatches(indexLf).map(b => b.id);
  const orderAfter = extractBatches(regrouped.text).map(b => b.id);
  const batchesMoved = orderBefore.filter((id, i) => orderAfter[i] !== id).length;

  const sourcePaths = new Set(built.flatMap(b => b.from));
  const targetPaths = new Set([...built, ...extra].map(f => f.path));
  const files = [...built, ...extra].map(f => {
    const text = withEol(f.text, f.eol ?? "\r\n");
    const only = f.kind === "plain" && f.from.length === 1 && f.from[0] !== f.path ? f.from[0] : null;
    return { path: f.path, text, renameFrom: only, kind: f.kind };
  });
  const renamed = new Set(files.map(f => f.renameFrom).filter(Boolean));
  const removals = [...sourcePaths].filter(p => !targetPaths.has(p) && !renamed.has(p)).sort();
  files.push({ path: indexPath, text: withEol(regrouped.text, detectEol(indexSrc)), renameFrom: null, kind: "index" });

  const testsBefore = [...sourcePaths].reduce((n, p) => n + parseQuenchFile(src(p), p).length, 0);
  const testsAfter = tagStats.reduce((n, s) => n + s.tests, 0);
  if (testsBefore !== testsAfter) return { errors: [`test count changed: ${testsBefore} before, ${testsAfter} after`] };

  return {
    errors: [],
    files,
    removals,
    tagRows,
    importChanges,
    describeStrips,
    tagStats,
    folders: regrouped.folders,
    batches: extractBatches(indexLf).length,
    keepOrder: Boolean(opts.keepOrder),
    batchesMoved,
    testsBefore,
    testsAfter,
    bodyLines: before.length,
    moves: files.filter(f => f.renameFrom).map(f => ({ from: f.renameFrom, to: f.path })),
  };
}

// ── the CLI ──────────────────────────────────────────────────────────────────

function makeIo(root, registry) {
  const abs = p => path.join(root, p);
  return {
    read: p => fs.readFileSync(abs(p), "utf8"),
    exists: p => fs.existsSync(abs(p)),
    testFiles: listQuenchFiles(root).filter(f => f !== q("index.mjs")),
    registry,
  };
}

export function loadManifest(root = ROOT) {
  return JSON.parse(fs.readFileSync(path.join(root, MANIFEST_FILE), "utf8"));
}

function isApplied(root) {
  const f = path.join(root, TAG_MAP_FILE);
  return fs.existsSync(f) && fs.readFileSync(f, "utf8").includes(APPLIED_MARKER);
}

function printPlan(plan, log) {
  const count = (list, key) => list.reduce((m, x) => m.set(x[key], (m.get(x[key]) ?? 0) + 1), new Map());
  const inPlace = plan.files.filter(f => f.kind === "plain" && !f.renameFrom);
  const built = plan.files.filter(f => !["plain", "index"].includes(f.kind));
  log(`files to write: ${plan.files.length} = ${plan.moves.length} plain moves + ${inPlace.length} edited in place + ${built.length} new, split or merged + index.mjs`);
  log(`old files to delete: ${plan.removals.length}`);
  log("");
  log("moves (old -> new):");
  for (const m of plan.moves) log(`  ${m.from.replace(`${QUENCH_DIR}/`, "")} -> ${m.to.replace(`${QUENCH_DIR}/`, "")}`);
  log("");
  log("new, split or merged files (built from the old files named):");
  for (const f of plan.files.filter(x => !x.renameFrom && x.kind !== "index" && x.kind !== "plain")) log(`  ${f.path.replace(`${QUENCH_DIR}/`, "")}  [${f.kind}]`);
  log("");
  log("deleted old files:");
  for (const p of plan.removals) log(`  ${p.replace(`${QUENCH_DIR}/`, "")}`);
  log("");
  log(`import rewrites: ${plan.importChanges.length}`);
  for (const [file, n] of count(plan.importChanges, "file")) log(`  ${file}: ${n}`);
  const sample = new Map();
  for (const c of plan.importChanges) sample.set(`${c.from} -> ${c.to}`, (sample.get(`${c.from} -> ${c.to}`) ?? 0) + 1);
  for (const [k, n] of sample) log(`    ${k}  (x${n})`);
  log("");
  log("tags (file: tests, tag range):");
  for (const s of plan.tagStats) log(`  ${s.file}: ${s.tests}  ${s.code}-01..${String(s.tests).padStart(2, "0")}`);
  const kinds = plan.tagRows.reduce((m, r) => {
    const k = r.oldTag === "-" ? "untagged" : /^\d+$/.test(r.oldTag) ? "plain number" : /\(describe\)$/.test(r.oldTag) ? "describe tag" : "old style";
    return m.set(k, (m.get(k) ?? 0) + 1);
  }, new Map());
  log(`old tags replaced or added: ${[...kinds].map(([k, n]) => `${k} ${n}`).join(", ")}`);
  log(`describe prefixes removed: ${plan.describeStrips.length}`);
  log("");
  log(`index.mjs: regrouped into ${plan.folders.length} folders (${plan.folders.join(", ")}), ${plan.batches} batches, ids and functions unchanged`);
  log(`batch ids unchanged: ${plan.batches} of ${plan.batches} (same id and register function)`);
  log(plan.keepOrder
    ? `batch order: KEPT (--keep-batch-order): the registerBatch calls stay in the old order, ${plan.batchesMoved} calls change place, only the imports are grouped by folder`
    : `batch order: CHANGED: the registerBatch calls are grouped by folder, ${plan.batchesMoved} of ${plan.batches} calls change place (use --keep-batch-order to keep the old run order)`);
  log(`tests: ${plan.testsBefore} before, ${plan.testsAfter} after`);
  log(`body check: OK (${plan.bodyLines} code lines compared before and after)`);
}

/**
 * @param {"snapshot"|"dry-run"|"apply"} mode
 * @returns {number} exit code
 */
export function run(mode, { root = ROOT, registry, keepOrder = false, log = console.log, error = console.error } = {}) {
  if (mode === "snapshot") {
    const target = path.join(root, BATCHES_FILE);
    if (fs.existsSync(target)) { error(`${BATCHES_FILE} already exists. Delete it by hand only if you are sure it was taken before the move.`); return 1; }
    const batches = extractBatches(fs.readFileSync(path.join(root, QUENCH_DIR, "index.mjs"), "utf8")).map((b, i) => ({ order: i + 1, ...b }));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, `${JSON.stringify({ batches }, null, 2)}\n`);
    log(`${BATCHES_FILE}: ${batches.length} batches`);
    return 0;
  }
  if (isApplied(root)) { error(`${TAG_MAP_FILE} has the applied marker: the reorganization already ran. Nothing to do.`); return 1; }
  const manifest = loadManifest(root);
  const plan = planReorg(manifest, makeIo(root, registry), { keepOrder });
  if (plan.errors.length) {
    error("the plan is not valid. Nothing was written:");
    for (const e of plan.errors) error(`  ${e}`);
    return 1;
  }
  printPlan(plan, log);
  if (mode === "dry-run") { log("\ndry run: nothing was written"); return 0; }
  if (mode !== "apply") { error("usage: node tools/ci/quench-reorg.mjs snapshot|dry-run|apply [--keep-batch-order]"); return 2; }

  // apply: the journal first, then the files, the tag map last (it holds the marker)
  const abs = p => path.join(root, p);
  const journal = [
    "Quench reorganization, Phase 2. Files changed by `node tools/ci/quench-reorg.mjs apply`.",
    "To go back, use your own git: restore every MOVE source, DELETE and EDIT path to its old content, and delete every CREATE path.",
    "",
    ...plan.moves.map(m => `MOVE   ${m.from} -> ${m.to}`),
    ...plan.files.filter(f => f.kind === "plain" && !f.renameFrom).map(f => `EDIT   ${f.path}`),
    ...plan.files.filter(f => !["plain", "index"].includes(f.kind)).map(f => `CREATE ${f.path}`),
    ...plan.removals.map(p => `DELETE ${p}`),
    `EDIT   ${QUENCH_DIR}/index.mjs`,
    `CREATE ${TAG_MAP_FILE}`,
    "",
  ].join("\n");
  fs.mkdirSync(path.dirname(abs(MOVES_FILE)), { recursive: true });
  fs.writeFileSync(abs(MOVES_FILE), journal);

  for (const f of plan.files) {
    fs.mkdirSync(path.dirname(abs(f.path)), { recursive: true });
    if (f.renameFrom) fs.renameSync(abs(f.renameFrom), abs(f.path));
    fs.writeFileSync(abs(f.path), f.text);
  }
  for (const p of plan.removals) fs.rmSync(abs(p));
  // remove source folders that are empty now (rmdir fails on a folder that still has files)
  const dirs = new Set([...plan.removals, ...plan.moves.map(m => m.from)].map(p => path.dirname(abs(p))));
  for (const d of dirs) { try { fs.rmdirSync(d); } catch { /* not empty: keep */ } }

  const after = scanQuench(root);
  if (after.entries.length !== plan.testsAfter) {
    error(`WARNING: the tree has ${after.entries.length} tests, the plan said ${plan.testsAfter}. See ${MOVES_FILE}.`);
    return 1;
  }
  const stats = { tests: plan.testsAfter, files: plan.tagStats.length, describePrefixes: plan.describeStrips.length };
  const map = renderTagMap(plan.tagRows, stats);
  fs.mkdirSync(path.dirname(abs(TAG_MAP_FILE)), { recursive: true });
  fs.writeFileSync(abs(TAG_MAP_FILE), map);
  log("");
  log("applied. Moved or created files:");
  for (const l of journal.split("\n").filter(x => /^(MOVE|CREATE|DELETE|EDIT)/.test(x))) log(`  ${l}`);
  log(`\n${MOVES_FILE} and ${TAG_MAP_FILE} were written.`);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const mode = process.argv[2] ?? "";
  if (!["snapshot", "dry-run", "apply"].includes(mode)) {
    console.error("usage: node tools/ci/quench-reorg.mjs snapshot|dry-run|apply [--keep-batch-order]");
    process.exit(2);
  }
  const keepOrder = process.argv.includes("--keep-batch-order");
  let registry;
  try {
    registry = (await import("../../tests/quench/_tags.mjs")).TAG_AREAS;
  } catch { registry = undefined; }
  process.exit(run(mode, { registry, keepOrder }));
}
