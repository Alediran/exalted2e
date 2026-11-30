// tests/lang/duplicate-keys.test.mjs
// JSON.parse keeps the last copy of a repeated key and drops the others with
// no error, so a repeated key hides text. This scans the raw text instead.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sortLangText } from "../../tools/ci/lang-sort.mjs";

const ROOT  = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const FILES = ["lang/en.json", "lang/es.json"];
const read  = file => fs.readFileSync(path.join(ROOT, file), "utf8");

/**
 * Find keys that appear more than once in the same JSON object.
 * @param {string} src  raw JSON text
 * @returns {string[]}  "<key> (line N)" for every repeated copy
 */
export function findDuplicateKeys(src) {
  const stack = [];          // one Set per open object, null per open array
  const dups  = [];
  let line = 1;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === "\n") line++;
    else if (c === "{") stack.push(new Set());
    else if (c === "[") stack.push(null);
    else if (c === "}" || c === "]") stack.pop();
    else if (c === '"') {
      const start = i;
      for (i++; src[i] !== '"'; i++) if (src[i] === "\\") i++;
      let j = i + 1;
      while (/\s/.test(src[j] ?? "")) j++;
      const keys = stack.at(-1);
      if (src[j] === ":" && keys) {
        const key = JSON.parse(src.slice(start, i + 1));
        if (keys.has(key)) dups.push(`${key} (line ${line})`);
        keys.add(key);
      }
    }
  }
  return dups;
}

function flatKeys(obj, prefix = "") {
  return Object.entries(obj).flatMap(([k, v]) =>
    v && typeof v === "object" ? flatKeys(v, `${prefix}${k}.`) : [`${prefix}${k}`]);
}

describe("sortLangText", () => {
  it("sorts every level by key, capitals first, with a final newline", () => {
    expect(sortLangText('{"b":{"z":"1","a":"2"},"a":"x","B":"y"}'))
      .toBe('{\n  "B": "y",\n  "a": "x",\n  "b": {\n    "a": "2",\n    "z": "1"\n  }\n}\n');
  });
});

describe("findDuplicateKeys", () => {
  it("finds a key repeated in the same object, with its line", () => {
    expect(findDuplicateKeys('{\n "a": "1",\n "b": "2",\n "a": "3"\n}')).toEqual(["a (line 4)"]);
  });
  it("allows the same key in different objects", () => {
    expect(findDuplicateKeys('{ "x": { "a": "1" }, "y": { "a": "2" } }')).toEqual([]);
  });
  it("ignores string values and array items that look like keys", () => {
    expect(findDuplicateKeys('{ "a": "a", "b": ["a", "a"], "c": "say \\"a\\": no" }')).toEqual([]);
  });
});

describe("lang files", () => {
  for (const file of FILES) {
    it(`${file} has no repeated keys`, () => {
      expect(findDuplicateKeys(read(file))).toEqual([]);
    });
  }

  for (const file of FILES) {
    it(`${file} is sorted by key (fix: node tools/ci/lang-sort.mjs write)`, () => {
      const text = read(file).replace(/\r\n/g, "\n");
      expect(text === sortLangText(text)).toBe(true);
    });
  }

  it("en.json and es.json have the same keys", () => {
    const [en, es] = FILES.map(f => new Set(flatKeys(JSON.parse(read(f)))));
    expect([...en].filter(k => !es.has(k)), "keys only in en.json").toEqual([]);
    expect([...es].filter(k => !en.has(k)), "keys only in es.json").toEqual([]);
  });
});
