// tests/quench/syntax.test.mjs
// Vitest. Checks every Quench file without running it (the files need Foundry globals):
//   1. The file parses as an ES module (no syntax error).
//   2. No helper function is nested by a misplaced brace.
//   3. tests/quench/index.mjs imports files that exist, imports every register*
//      export that the files define, and passes each one to registerBatch().
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "@babel/parser";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const QUENCH = path.join(ROOT, "tests/quench");

/** Files that define register* functions on purpose but index.mjs does not import. Keep empty. */
const ORPHAN_ALLOWLIST = [];

/** Every .mjs under tests/quench, except the Vitest files, as paths relative to tests/quench. */
function listFiles(dir = "") {
  const out = [];
  for (const e of fs.readdirSync(path.join(QUENCH, dir), { withFileTypes: true })) {
    const rel = dir ? `${dir}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...listFiles(rel));
    else if (e.name.endsWith(".mjs") && !e.name.endsWith(".test.mjs")) out.push(rel);
  }
  return out.sort();
}

const FILES = listFiles();
const read = rel => fs.readFileSync(path.join(QUENCH, rel), "utf8");

/**
 * Function declarations that start at column 0 but are not top-level.
 * A misplaced brace can leave the file valid while a helper ends up inside another
 * function. This repo writes top-level functions at column 0, so a column-0
 * declaration that is not a direct child of the program is a mistake.
 * (Brace counting would add nothing: an unbalanced file already fails to parse.)
 */
function findNestedColumnZeroFunctions(text) {
  const ast = parse(text, { sourceType: "module" });
  const lines = text.split(/\r?\n/);
  const top = new Set();
  for (const node of ast.program.body) {
    const d = node.type === "ExportNamedDeclaration" || node.type === "ExportDefaultDeclaration" ? node.declaration : node;
    if (d && d.type === "FunctionDeclaration") top.add(d);
  }
  const bad = [];
  const visit = node => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) { node.forEach(visit); return; }
    if (node.type === "FunctionDeclaration" && !top.has(node)) {
      const line = node.loc.start.line;
      if (/^(export\s+(default\s+)?)?(async\s+)?function\b/.test(lines[line - 1])) bad.push({ line, name: node.id?.name ?? "(anonymous)" });
    }
    for (const [key, value] of Object.entries(node)) {
      if (key !== "loc" && key !== "extra") visit(value);
    }
  };
  visit(ast.program);
  return bad;
}

describe("findNestedColumnZeroFunctions", () => {
  it("accepts top-level functions at column 0", () => {
    const text = ["async function a() {", "  return 1;", "}", "export function b() {", "  return 2;", "}"].join("\n");
    expect(findNestedColumnZeroFunctions(text)).toEqual([]);
  });

  it("accepts an indented helper inside a function", () => {
    const text = ["export function registerX() {", "  async function helper() { return 1; }", "  return helper;", "}"].join("\n");
    expect(findNestedColumnZeroFunctions(text)).toEqual([]);
  });

  it("flags a column-0 helper that a missing brace pulled inside another function", () => {
    const text = [
      "export function registerX(context) {",
      "  const a = 1;",
      "",            // the closing brace of registerX is missing here
      "async function helper() {",
      "  return a;",
      "}",
      "}",            // so the last brace closes registerX at the end of the file
    ].join("\n");
    expect(findNestedColumnZeroFunctions(text)).toEqual([{ line: 4, name: "helper" }]);
  });

  it("flags a column-0 declaration inside a block", () => {
    const text = ["if (true) {", "async function inner() {}", "}"].join("\n");
    expect(findNestedColumnZeroFunctions(text)).toEqual([{ line: 2, name: "inner" }]);
  });
});

describe("Quench files: syntax", () => {
  it("finds the Quench files", () => {
    expect(FILES.length).toBeGreaterThan(60);
    expect(FILES).toContain("index.mjs");
  });

  it.each(FILES)("%s parses as an ES module", rel => {
    try {
      parse(read(rel), { sourceType: "module" });
    } catch (err) {
      throw new Error(`Syntax error in tests/quench/${rel}: ${err.message}`);
    }
  });

  it.each(FILES)("%s has no nested column-0 function", rel => {
    expect(findNestedColumnZeroFunctions(read(rel)), `tests/quench/${rel}`).toEqual([]);
  });
});

describe("Quench index.mjs wiring", () => {
  const index = read("index.mjs");

  // import { a, b } from "./x.mjs";  and  import "./x.mjs";
  const imports = [...index.matchAll(/import\s*(?:\{([^}]*)\}\s*from\s*)?["'](\.[^"']+)["']/g)].map(m => ({
    names: (m[1] ?? "").split(",").map(s => s.trim()).filter(Boolean),
    spec: m[2],
    rel: path.posix.normalize(m[2]),
  }));

  it("imports files that exist", () => {
    const missing = imports.filter(i => !fs.existsSync(path.join(QUENCH, i.rel))).map(i => i.spec);
    expect(missing).toEqual([]);
  });

  it("imports every file that exports a register* function (no orphan batches)", () => {
    const imported = new Set(imports.map(i => i.rel));
    const orphans = FILES
      .filter(rel => !rel.startsWith("_helpers/") && rel !== "index.mjs" && rel !== "_tags.mjs")
      .filter(rel => /export\s+(?:async\s+)?function\s+register\w*/.test(read(rel)))
      .filter(rel => !imported.has(rel) && !ORPHAN_ALLOWLIST.includes(rel));
    expect(orphans).toEqual([]);
  });

  it("imports every register* function that each file exports", () => {
    const missing = [];
    for (const i of imports) {
      if (!fs.existsSync(path.join(QUENCH, i.rel)) || i.rel.startsWith("_helpers/")) continue;
      for (const m of read(i.rel).matchAll(/export\s+(?:async\s+)?function\s+(register\w*)/g)) {
        if (!i.names.includes(m[1])) missing.push(`${i.rel}: ${m[1]}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("passes every imported register* function to registerBatch(), with unique batch ids", () => {
    const calls = [...index.matchAll(/registerBatch\(\s*"([^"]+)"\s*,\s*(\w+)/g)].map(m => ({ id: m[1], fn: m[2] }));
    expect(calls.length).toBeGreaterThan(0);
    const ids = calls.map(c => c.id);
    expect(ids.filter((id, n) => ids.indexOf(id) !== n), "repeated batch ids").toEqual([]);
    const imported = imports.flatMap(i => i.names).filter(n => n.startsWith("register"));
    const unused = imported.filter(n => !calls.some(c => c.fn === n));
    expect(unused, "imported but never registered").toEqual([]);
    const unknown = calls.filter(c => !imported.includes(c.fn)).map(c => c.fn);
    expect(unknown, "registered but not imported").toEqual([]);
  });
});
