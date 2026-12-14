import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = p => fs.readFileSync(path.join(root, p), "utf8");

describe("live UI adopts the shared kit", () => {
  it("prompt modal choices use ex2e-btn and the footer, first is primary", () => {
    const t = read("templates/live/prompt-modal.hbs");
    expect(t).toContain('class="ex2e-live-prompt-choices ex2e-footer"');
    expect(t).toContain("ex2e-btn{{#if @first}} ex2e-btn--primary{{/if}}");
    expect(t).toContain('data-action="choose"');
  });
  it("_live.css targets .ex2e-btn in the prompt choices", () => {
    const css = read("styles/_live.css");
    expect(css).toContain(".ex2e-live-prompt-choices.ex2e-footer .ex2e-btn {");
    expect(css).toContain("flex: 1 1 0;");
    expect(css).toContain(".ex2e-live-prompt-choices.ex2e-footer { flex-wrap: nowrap; }");
    expect(css).not.toContain(".ex2e-live-prompt-choices button {");
  });
  it("toast Undo/Homing buttons keep old classes and add kit classes", () => {
    const js = read("module/live/ui/toast-host.mjs");
    expect(js).toContain('"ex2e-btn ex2e-btn--ghost ex2e-live-toast-undo"');
    expect(js).toContain('"ex2e-btn ex2e-btn--ghost ex2e-live-toast-homing"');
  });
  it("session log buttons use the kit and keep old classes", () => {
    const t = read("templates/live/session-log.hbs");
    expect(t).toContain('class="ex2e-btn ex2e-btn--ghost ex2e-live-log-undo"');
    expect(t).toContain('class="ex2e-btn ex2e-btn--ghost ex2e-live-log-homing"');
    expect(t).toMatch(/<button type="button" class="ex2e-btn ex2e-btn--danger" data-action="clearLog">/);
  });
});
