import { describe, it, expect } from "vitest";
import fs from "node:fs";

const FILES = ["add-specialty-dialog", "combo-charm-picker-dialog", "coordination-dialog", "flurry-declaration-dialog",
  "formula-builder-dialog", "resplendent-paradox-dialog", "sorcery-cast-dialog", "step2-social-defense-dialog", "virtueflaw-picker-dialog"];

describe("footer dialogs use the kit", () => {
  for (const f of FILES) {
    it(`${f} has a kit footer and kit buttons`, () => {
      const t = fs.readFileSync(`templates/dialog/${f}.hbs`, "utf8");
      expect(t).toContain('class="ex2e-footer"');
      expect(t).not.toMatch(/form-footer|btn-roll\b|btn-confirm|btn-cancel/);
      expect(t).toMatch(/class="ex2e-btn ex2e-btn--primary"/);
    });
  }
});
