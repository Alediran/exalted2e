import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

// Dialog content in these files must use kit classes, not inline styles or legacy form-group markup.
const FILES = [
  "module/documents/item.mjs",
  "module/hooks/ui-buttons.mjs",
  "module/hooks/item-lifecycle.mjs",
  "module/combat/attack-steps.mjs"
];

// No exceptions left: every dialog form uses kit classes.
const ALLOWED_STYLE = [];

describe("inline form styles in dialog content", () => {
  for (const file of FILES) {
    const src = readFileSync(file, "utf8");

    it(`${file} has no legacy form-group / field-group markup`, () => {
      expect(src).not.toMatch(/class="(form-group|field-group)"/);
    });

    it(`${file} has no inline style="" except allowed exceptions`, () => {
      let rest = src;
      for (const ok of ALLOWED_STYLE) rest = rest.split(ok).join("");
      expect(rest).not.toContain('style="');
    });
  }

  it("radio lists use the choice-list kit class", () => {
    const item = readFileSync("module/documents/item.mjs", "utf8");
    expect(item).toContain('<form class="ex2e-choice-list">');
    expect(item).toContain('class="ex2e-input-xs"');
  });
});
