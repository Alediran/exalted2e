// tests/styles/chat-cards-css.test.mjs
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { EX2E } from "../../module/config.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CSS_PATH = path.join(ROOT, "styles/_chat-cards.css");

describe("_chat-cards.css", () => {
  it("is loaded by system.json right after _chat.css", () => {
    const styles = JSON.parse(fs.readFileSync(path.join(ROOT, "system.json"), "utf8")).styles;
    expect(styles.indexOf("styles/_chat-cards.css")).toBe(styles.indexOf("styles/_chat.css") + 1);
  });

  const css = fs.existsSync(CSS_PATH) ? fs.readFileSync(CSS_PATH, "utf8") : "";
  // The .ex2e-btn family moved to _kit.css.
  const kit = fs.readFileSync(path.join(ROOT, "styles/_kit.css"), "utf8");

  it("sets --ex2e-card-accent for every registered family", () => {
    for (const fam of Object.values(EX2E.chatCardFamilies)) {
      expect(css, fam.cssClass).toMatch(new RegExp(`\\.${fam.cssClass}\\s*\\{[^}]*--ex2e-card-accent:`));
    }
  });

  it("styles every banner state and button variant, and the reversed alias", () => {
    for (const s of ["success", "failure", "botch", "warning", "info"]) expect(css).toContain(`.ex2e-card__banner--${s}`);
    for (const v of ["primary", "danger", "done"]) expect(kit).toContain(`.ex2e-btn--${v}`);
    expect(kit).toContain(".ex2e-btn.is-reversed");
  });

  it("does not override die-chip tint backgrounds", () => {
    const m = css.match(/\.ex2e-card \.die-result\s*\{([^}]*)\}/);
    expect(m).not.toBeNull();
    expect(m[1]).not.toContain("background");
  });

  it("has light-mode banner overrides", () => {
    expect(css).toMatch(/body\.ex2e-light-mode \.ex2e-card__banner--success/);
  });

  it("has the Phase 1b shell components", () => {
    for (const sel of [
      ".ex2e-card__chips", ".ex2e-card__chip", ".ex2e-card__note--accent",
      ".ex2e-card__section > .ex2e-card__actions",
    ]) expect(css, sel).toContain(sel);
    for (const sel of [".ex2e-btn--icon", ".ex2e-btn s"]) expect(kit, sel).toContain(sel);
  });
});
