import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = p => fs.readFileSync(path.join(root, p), "utf8");

const PARTIAL = "systems/exalted2e/templates/actor/_partials/charm-row-controls.hbs";
const LISTS = [
  "templates/actor/character/tab-charms.hbs",
  "templates/actor/character/tab-martial-arts.hbs",
  "templates/actor/fairfolk/tab-charms.hbs",
  "templates/actor/npc/body.hbs",
];

describe("charm row controls partial", () => {
  it.each(LISTS)("%s uses the shared partial", file => {
    expect(read(file)).toContain(PARTIAL);
  });
  it.each(LISTS)("%s has no emoji row buttons", file => {
    // NPC attack rows keep their own delete button (not a charm row).
    const text = read(file).split("\n").filter(l => !l.includes("deleteAttack") && !l.includes("rollNpcAttack")).join("\n");
    for (const emoji of ["⚡", "✏", "🗑", "💬", "⊕", "⊖"]) expect(text).not.toContain(emoji);
  });
  it.each(LISTS)("%s no longer pastes the activate button", file => {
    expect(read(file)).not.toMatch(/<button[^>]*data-action="activateCharm"/);
  });
  it("the partial is pre-loaded", () => {
    expect(read("module/setup/register-handlebars.mjs")).toContain(PARTIAL);
  });
  it("the partial keeps the selectors the sheets use", () => {
    const p = read("templates/actor/_partials/charm-row-controls.hbs");
    for (const a of ["activateCharm", "sendItemToChat", "editItem", "deleteItem", "installCharm", "uninstallCharm", "createSubmodule", "activateCombo"]) {
      expect(p).toContain(`data-action="${a}"`);
    }
    expect(p).toContain("charm-power-on");
    expect(p).toContain("charm-commit-chip");
    for (const icon of ["fa-comment", "fa-pen-to-square", "fa-trash", "fa-plug", "fa-plug-circle-xmark", "fa-infinity", "fa-hat-wizard"]) {
      expect(p).toContain(icon);
    }
  });
  it("the partial never wraps itself in a form and uses type=button", () => {
    const p = read("templates/actor/_partials/charm-row-controls.hbs");
    expect(p).not.toContain("<form");
    expect(p).not.toMatch(/<button(?![^>]*type="button")/);
  });
  it("the three sheets attach charmButtonStates and guard aria-disabled clicks", () => {
    for (const f of ["character-sheet", "fairfolk-sheet", "npc-sheet"]) {
      const src = read(`module/sheets/actor/${f}.mjs`);
      expect(src).toContain("charmButtonStates");
      expect(src).toContain('aria-disabled") === "true"');
    }
  });
  it("the character header committed block shows the link icon", () => {
    const h = read("templates/actor/character/header.hbs");
    expect(h).toMatch(/mote-pool-committed[\s\S]*?fa-link/);
  });
});

describe("charm row CSS", () => {
  const layout = read("styles/_sheet-layout.css");
  const components = read("styles/_components.css");
  const stripped = css => css.replace(/\/\*[\s\S]*?\*\//g, "");

  it(".charm-active is defined once", () => {
    const count = [...stripped(layout).matchAll(/(^|\n)\s*\.charm-active\s*\{/g)].length;
    expect(count).toBe(1);
  });
  it(".charm-power-on has no literal color", () => {
    const rule = stripped(layout).match(/button\.charm-power-on\s*\{[^}]*\}/)[0];
    expect(rule).not.toMatch(/rgba?\(/);
    expect(rule).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });
  it(".charm-commit-chip uses tokens only", () => {
    const rule = stripped(layout).match(/\.charm-commit-chip\s*\{[^}]*\}/)[0];
    expect(rule).not.toMatch(/rgba?\(/);
    expect(rule).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });
  it(".item-controls buttons have focus, disabled and danger states", () => {
    expect(components).toContain(".item-controls button:focus-visible");
    expect(components).toContain('.item-controls button[aria-disabled="true"]');
    expect(components).toContain(".item-controls button:disabled");
    expect(components).toContain(".item-controls button.charm-delete-btn:hover");
  });
});
