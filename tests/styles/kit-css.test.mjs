import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = p => fs.readFileSync(path.join(root, p), "utf8");
const kit = () => read("styles/_kit.css");

// Every class the kit promises. Add a name here when you add a class to _kit.css.
export const KIT_CLASSES = [
  "ex2e-btn", "ex2e-btn--primary", "ex2e-btn--danger", "ex2e-btn--ghost", "ex2e-btn--done", "ex2e-btn--icon",
  "ex2e-chip", "ex2e-footer", "ex2e-field", "ex2e-section", "ex2e-choice-list", "ex2e-note",
  "ex2e-note--info", "ex2e-note--warning", "ex2e-note--danger",
  "ex2e-field--row", "ex2e-input-xs", "ex2e-stack", "ex2e-grid-2", "ex2e-span-all", "ex2e-grow", "ex2e-list",
  "ex2e-checks", "ex2e-check", "ex2e-pick-list", "ex2e-pick-row", "ex2e-pick-icon", "ex2e-pick-badge", "ex2e-pick-total",
];

describe("_kit.css", () => {
  it.each(KIT_CLASSES)("defines .%s", cls => {
    expect(kit()).toContain(`.${cls}`);
  });
  it("button rules out-rank the _base.css reset", () => {
    expect(kit()).toContain(":is(.ex2e-btn, .exalted2e button.ex2e-btn)");
  });
  it("_chat-cards.css no longer defines the button family", () => {
    expect(read("styles/_chat-cards.css")).not.toMatch(/^\.ex2e-btn\s*\{/m);
  });
  it("system.json loads _kit.css after _components.css and before _chat-cards.css", () => {
    const styles = JSON.parse(read("system.json")).styles;
    const i = styles.indexOf("styles/_kit.css");
    expect(i).toBeGreaterThan(styles.indexOf("styles/_components.css"));
    expect(i).toBeLessThan(styles.indexOf("styles/_chat-cards.css"));
  });
  it("defines danger and warning tokens in both themes", () => {
    const v = read("styles/_variables.css");
    const [dark, light] = v.split("body.ex2e-light-mode");
    for (const t of ["--ex2e-danger:", "--ex2e-warning:"]) {
      expect(dark).toContain(t);
      expect(light).toContain(t);
    }
  });
});

describe("_kit.css toasts and pip hover", () => {
  it("restyles Foundry notifications with kit tokens only", () => {
    const css = kit();
    const block = css.slice(css.indexOf("Toasts (ui.notifications)"));
    expect(block).toContain("#notifications > .notification");
    expect(block).not.toMatch(/#[0-9a-f]{3,6}\b|rgba?\(/i);
  });
  it("defines one shared hover preview for every pip family", () => {
    const css = kit();
    for (const sel of [".dot-rating:not(.readonly) .dot", ".wp-pip", ".limit-pip", ".exc-pip", ".box-rating .box"]) {
      expect(css).toContain(sel);
    }
    expect(css).toContain(":has(~");
  });
});
