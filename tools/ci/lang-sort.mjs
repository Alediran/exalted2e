// tools/ci/lang-sort.mjs
// Keeps lang/*.json sorted by key at every level (plain character order, the
// same as `jq -S`: capitals before lower case), 2-space indent, LF, final newline.
//
//   node tools/ci/lang-sort.mjs check   exit 1 when a file is not sorted
//   node tools/ci/lang-sort.mjs write   sort the files in place
//
// tests/lang/duplicate-keys.test.mjs uses sortLangText() as the guard.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const LANG_FILES = ["lang/en.json", "lang/es.json"];

const byKey = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function sortDeep(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return v;
  return Object.fromEntries(Object.keys(v).sort(byKey).map(k => [k, sortDeep(v[k])]));
}

/**
 * The sorted form of a lang file's text.
 * @param {string} text  raw JSON
 * @returns {string}
 */
export function sortLangText(text) {
  return JSON.stringify(sortDeep(JSON.parse(text)), null, 2) + "\n";
}

function main(mode) {
  let unsorted = 0;
  for (const rel of LANG_FILES) {
    const file = path.join(ROOT, rel);
    const text = fs.readFileSync(file, "utf8");
    const sorted = sortLangText(text);
    if (text.replace(/\r\n/g, "\n") === sorted) continue;
    if (mode === "write") {
      fs.writeFileSync(file, sorted);
      console.log(`${rel}: sorted`);
    } else {
      unsorted++;
      console.log(`${rel}: not sorted (run: node tools/ci/lang-sort.mjs write)`);
    }
  }
  if (mode !== "write") console.log(unsorted ? `${unsorted} file(s) not sorted` : "lang files sorted");
  return unsorted ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const mode = process.argv[2] ?? "check";
  if (!["check", "write"].includes(mode)) {
    console.error("usage: node tools/ci/lang-sort.mjs check|write");
    process.exit(2);
  }
  process.exit(main(mode));
}
