import { describe, it, expect } from "vitest";
import fs from "node:fs";

// Dialog content in these sheet/flow files must use kit classes, not inline styles or form-group markup.
const FILES = [
  "module/sheets/actor/character-sheet.mjs",
  "module/sheets/item/spell-sheet.mjs",
  "module/ui/ghost-summon-flow.mjs",
  "module/ui/demon-summon-flow.mjs",
  "module/sheets/item/generic-item-sheet.mjs",
];
// Allowed exceptions: none. (register-settings.mjs uses .form-group only to query Foundry's own settings DOM.)

describe("sheet/flow dialog content uses kit classes", () => {
  for (const file of FILES) {
    const src = fs.readFileSync(file, "utf8");
    it(`${file} has no inline style attributes`, () => {
      expect(src).not.toMatch(/style="/);
    });
    it(`${file} has no legacy form-group / field-group markup`, () => {
      expect(src).not.toMatch(/class="(form-group|field-group)"/);
    });
  }
  it("number inputs use ex2e-input-xs, not fixed widths", () => {
    for (const file of FILES) expect(fs.readFileSync(file, "utf8")).not.toMatch(/width:\s*(60px|5em)/);
  });
});
