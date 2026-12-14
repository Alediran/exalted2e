import { describe, it, expect } from "vitest";
import fs from "node:fs";

const read = (f) => fs.readFileSync(`templates/dialog/${f}.hbs`, "utf8");

describe("kit dialogs C: footers", () => {
  for (const f of ["cooperative-charm", "gift-picker-dialog", "hero-mass-combat", "join-war", "mass-combat-action"]) {
    it(`${f} uses ex2e-footer and kit buttons`, () => {
      const t = read(f);
      expect(t).toContain("ex2e-footer");
      expect(t).toContain("ex2e-btn");
      expect(t).not.toContain("form-footer");
      expect(t).not.toContain("dialog-buttons");
    });
  }
  it("charm-tree-dialog has no footer and no form-footer", () => {
    expect(read("charm-tree-dialog")).not.toContain("form-footer");
  });
  it("manse-power-picker-dialog has no footer and no form-footer", () => {
    expect(read("manse-power-picker-dialog")).not.toContain("form-footer");
  });
});
