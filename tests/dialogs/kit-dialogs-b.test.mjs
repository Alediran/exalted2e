import { describe, it, expect } from "vitest";
import fs from "node:fs";

const FILES = ["crafting-roll-dialog", "artifact-crafting-dialog", "destiny-creation", "eruption-allocation",
  "import-dialog", "countermagic-dialog", "anima-color-dialog", "shapeshift-dialog"];

describe("batch B dialogs use the kit", () => {
  for (const f of FILES) {
    it(`${f} has a kit footer and kit buttons`, () => {
      const t = fs.readFileSync(`templates/dialog/${f}.hbs`, "utf8");
      expect(t).toContain("ex2e-footer");
      expect(t).toContain("ex2e-btn");
      expect(t).not.toContain("form-footer");
      expect(t).not.toMatch(/btn-roll\b|btn-abandon|btn-complete|btn-retry|btn-confirm|btn-cancel|create-btn|crafting-dialog-footer|acd-footer/);
    });
  }

  it("keeps the eruption confirm hook class the dialog JS reads", () => {
    const t = fs.readFileSync("templates/dialog/eruption-allocation.hbs", "utf8");
    expect(t).toMatch(/class="ex2e-btn ex2e-btn--primary eruption-confirm-btn"/);
  });

  it("dead per-dialog button css is gone", () => {
    const css = fs.readFileSync("styles/_dialog.css", "utf8") + fs.readFileSync("styles/_actor.css", "utf8");
    expect(css).not.toMatch(/\.crafting-dialog-footer|\.import-footer|\.countermagic-dialog \.btn-|\.destiny-creation-form \.form-footer|\.crafting-roll-dialog \.btn-|\.artifact-crafting-dialog \.btn-/);
  });
});
