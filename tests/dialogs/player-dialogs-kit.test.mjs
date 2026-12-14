import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = p => fs.readFileSync(path.join(root, p), "utf8");

const TEMPLATES = {
  "roll-dialog.hbs":           ["confirmRoll"],
  "attack-dialog.hbs":         ["confirmAttack"],
  "social-attack-dialog.hbs":  ["confirmSocialAttack"],
  "step2-defense-dialog.hbs":  ["confirm", "cancel"],
  "counterattack-dialog.hbs":  ["confirm", "cancel"]
};

describe("player dialog templates use the kit", () => {
  for (const [file, actions] of Object.entries(TEMPLATES)) {
    describe(file, () => {
      const t = read(`templates/dialog/${file}`);
      it("uses the kit footer and buttons", () => {
        expect(t).toContain('class="ex2e-footer"');
        expect(t).not.toContain("btn-roll");
        expect(t).not.toContain("form-footer");
        expect(t).toContain("ex2e-btn ex2e-btn--primary");
      });
      it("keeps its data-action values", () => {
        for (const a of actions) expect(t).toContain(`data-action="${a}"`);
      });
    });
  }
});

describe("no module file sets tag: dialog", () => {
  const files = [];
  const walk = dir => {
    for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(rel);
      else if (e.name.endsWith(".mjs")) files.push(rel);
    }
  };
  walk("module");
  it("finds module files", () => expect(files.length).toBeGreaterThan(50));
  it("has no executable tag: \"dialog\" option", () => {
    const offenders = files.filter(f => read(f).split(/\r?\n/).some(line => {
      const l = line.trim();
      if (l.startsWith("//") || l.startsWith("*") || l.startsWith("/*")) return false;
      return /tag\s*:\s*["']dialog["']/.test(l);
    }));
    expect(offenders).toEqual([]);
  });
});
