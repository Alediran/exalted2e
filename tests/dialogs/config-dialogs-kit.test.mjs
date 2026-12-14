import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = p => fs.readFileSync(path.join(root, p), "utf8");

const TEMPLATES = {
  "templates/dialog/purchase-confirm-dialog.hbs":   ["confirmPurchase", "bypassPurchase"],
  "templates/dialog/permissions-config-dialog.hbs": ["resetDefaults"],
  "templates/dialog/xp-costs-config-dialog.hbs":    ["resetDefaults"],
  "templates/dialog/action-bar-config.hbs":         ["moveUp", "moveDown"],
  "templates/apps/native-ma-styles-config.hbs":     []
};

describe("config and purchase dialog templates use the kit", () => {
  for (const [file, actions] of Object.entries(TEMPLATES)) {
    describe(file, () => {
      const t = read(file);
      it("uses the kit footer and buttons", () => {
        expect(t).toContain('class="ex2e-footer"');
        expect(t).not.toContain("form-footer");
        expect(t).not.toContain("btn-roll");
        expect(t).not.toContain('class="ex2e-danger"');
        expect(t).toContain("ex2e-btn");
      });
      it("keeps its data-action values", () => {
        for (const a of actions) expect(t).toContain(`data-action="${a}"`);
      });
    });
  }

  it("purchase: confirm is primary, bypass is plain, warning is a danger note", () => {
    const t = read("templates/dialog/purchase-confirm-dialog.hbs");
    expect(t).toMatch(/class="ex2e-btn ex2e-btn--primary"[^>]*data-action="confirmPurchase"/);
    expect(t).toMatch(/class="ex2e-btn purchase-bypass-btn"[^>]*data-action="bypassPurchase"/);
    expect(t).toMatch(/class="purchase-overdraft ex2e-note ex2e-note--danger"/);
    expect(t).toContain("ex2e-field");
  });

  it("settings menus: save is a primary submit, reset is danger", () => {
    for (const f of ["permissions-config-dialog", "xp-costs-config-dialog"]) {
      const t = read(`templates/dialog/${f}.hbs`);
      expect(t).toContain('class="ex2e-btn ex2e-btn--danger" data-action="resetDefaults"');
      expect(t).toContain('<button type="submit" class="ex2e-btn ex2e-btn--primary">');
    }
    for (const f of ["templates/dialog/action-bar-config.hbs", "templates/apps/native-ma-styles-config.hbs"]) {
      expect(read(f)).toContain('<button type="submit" class="ex2e-btn ex2e-btn--primary">');
    }
  });

  it("dead per-dialog form-footer css is gone", () => {
    const css = read("styles/_components.css");
    expect(css).not.toMatch(/\.ex2e-(xp-costs|permissions)-config \.form-footer/);
    expect(css).not.toContain("button.ex2e-danger");
  });
});
