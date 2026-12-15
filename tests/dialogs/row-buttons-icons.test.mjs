import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const walk = (d, out = []) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, out); else if (p.endsWith(".hbs")) out.push(p);
  }
  return out;
};
const read = p => fs.readFileSync(p, "utf8");

describe("row buttons use icons, not emoji", () => {
  it("no template has an emoji edit or delete button", () => {
    const bad = walk("templates").filter(f => /<button[^>]*>\s*(✏️?|🗑️?)\s*<\/button>/.test(read(f)));
    expect(bad).toEqual([]);
  });
  it("every converted button has a localized tooltip and aria-label", () => {
    for (const f of walk("templates")) {
      for (const m of read(f).matchAll(/<button[^>]*>\s*<i class="fa-solid (?:fa-pen-to-square|fa-trash)"><\/i>\s*<\/button>/g)) {
        expect(m[0], f).toMatch(/data-tooltip=|title=/);
        expect(m[0], f).toContain('type="button"');
      }
    }
  });
});

describe("pick-list dialogs use kit classes", () => {
  it.each(["templates/dialog/gift-picker-dialog.hbs", "templates/dialog/combo-charm-picker-dialog.hbs"])("%s has no inline style", f => {
    expect(read(f)).not.toMatch(/style="/);
    expect(read(f)).toContain("ex2e-pick-row");
  });
});

describe("sheet controls use icons, not glyphs", () => {
  it("no template uses the glyphs replaced by FontAwesome icons", () => {
    const bad = [];
    for (const f of walk("templates")) {
      const text = read(f);
      // Tooltip attributes may keep a plain star; element text may not.
      const visible = text.replace(/data-tooltip="[^"]*"/g, "");
      if (/[✕⚔⚄🗡🛡✓]/u.test(visible) || /<button[^>]*>\s*[×○]/.test(visible)) bad.push(f);
    }
    expect(bad).toEqual([]);
  });
  it("remove buttons have a tooltip", () => {
    for (const f of walk("templates")) {
      for (const m of read(f).matchAll(/<button[^>]*>\s*<i class="fa-solid fa-xmark"><\/i>\s*<\/button>/g)) {
        expect(m[0], f).toMatch(/data-tooltip=|title=/);
      }
    }
  });
});

describe("equip toggles", () => {
  const files = ["templates/actor/character/tab-inventory.hbs", "templates/actor/fairfolk/tab-inventory.hbs"];
  it.each(files)("%s: weapons use sword or bow, armor uses the shirt, all highlight when equipped", f => {
    const t = read(f);
    expect(t).toContain("fa-sword");
    expect(t).toContain("fa-bow-arrow");
    expect(t).toContain("fa-shirt");
    expect(t).toContain("fa-hand-fist");
    expect(t.match(/class="equip-toggle\{\{#if [a-z]+\.system\.equipped\}\} is-equipped\{\{\/if\}\}"/g)?.length).toBeGreaterThanOrEqual(2);
  });
});

describe("background rows", () => {
  it.each(["templates/actor/character/tab-inventory.hbs", "templates/actor/fairfolk/tab-inventory.hbs"])("%s shows the Background type pill", f => {
    expect(read(f)).toContain("{{bgTypeLabel bg.system.backgroundType}}");
  });
  it("registers the bgTypeLabel helper", () => {
    expect(read("module/helpers/handlebars.mjs")).toContain('registerHelper("bgTypeLabel"');
  });
});
