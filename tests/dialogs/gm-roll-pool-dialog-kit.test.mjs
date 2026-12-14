import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = p => fs.readFileSync(path.join(root, p), "utf8");

describe("GmRollPoolDialog on Ex2eDialog", () => {
  const js = read("module/dialogs/gm-roll-pool-dialog.mjs");
  it("extends Ex2eDialog and keeps its id and exports", () => {
    expect(js).toContain("extends Ex2eDialog");
    expect(js).toContain('id:       "ex2e-gm-roll-pool-dialog"');
    expect(js).toContain("export function computeGmRollPool");
  });
  it("no longer carries its own promise wiring", () => {
    expect(js).not.toContain("_resolve");
    expect(js).not.toContain("_onClose");
    expect(js).not.toContain("static async prompt");
    expect(js).toContain("async _collect()");
  });
  it("template footer uses the kit", () => {
    const t = read("templates/dialog/gm-roll-pool.hbs");
    expect(t).toContain('<div class="ex2e-footer">');
    expect(t).toContain('class="ex2e-btn ex2e-btn--primary" data-action="confirm"');
    expect(t).toContain('class="ex2e-btn" data-action="cancel"');
    expect(t).not.toContain("dialog-buttons");
  });
});
