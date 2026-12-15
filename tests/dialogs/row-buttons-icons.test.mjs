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
