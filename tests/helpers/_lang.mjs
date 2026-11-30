// Real-language i18n stand-in for Foundry-free tests. Reads lang/<lang>.json
// (everything is nested under "EX2E") and mimics game.i18n.localize / format.
import fs from "node:fs";

function load(lang) {
  return JSON.parse(fs.readFileSync(new URL(`../../lang/${lang}.json`, import.meta.url), "utf8"));
}

export function makeI18n(lang = "en") {
  const data = load(lang);
  const lookup = key => key.split(".").reduce((o, k) => (o == null ? o : o[k]), data);
  const has = key => typeof lookup(key) === "string";
  return {
    has,
    localize: key => (has(key) ? lookup(key) : key),
    format: (key, d = {}) => String(has(key) ? lookup(key) : key)
      .replace(/\{(\w+)\}/g, (m, n) => (n in d ? String(d[n]) : m)),
  };
}
