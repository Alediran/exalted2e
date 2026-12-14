import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const read = p => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

describe("session log redesign (source text)", () => {
  const t = read("templates/live/session-log.hbs");
  it("renders each entry as a card and keeps legacy classes", () => {
    expect(t).toContain("ex2e-live-log-card");
    expect(t).toContain("ex2e-live-log-item");
    expect(t).toContain("ex2e-live-log-time");
    expect(t).toContain("ex2e-live-log-list");
    expect(t).toContain("ex2e-live-log-empty");
  });
  it("has family filter pills", () => {
    expect(t).toContain('data-action="setFilter"');
    expect(t).toContain("data-family");
    expect(t).toContain("ex2e-btn--primary");
  });
  it("keeps undo/homing actions as ghost kit buttons", () => {
    expect(t).toContain('data-action="undoEvent"');
    expect(t).toContain('data-action="homingEvent"');
    expect(t).toContain("ex2e-btn ex2e-btn--ghost ex2e-live-log-undo");
    expect(t).toContain("ex2e-btn ex2e-btn--ghost ex2e-live-log-homing");
  });
  it("uses the kit footer with a danger Clear button", () => {
    expect(t).toContain('<footer class="ex2e-footer">');
    expect(t).toMatch(/class="ex2e-btn ex2e-btn--danger" data-action="clearLog"/);
  });
  it("session-log.mjs wires the filter and confirm", () => {
    const js = read("module/live/ui/session-log.mjs");
    expect(js).toContain("setFilter");
    expect(js).toContain("ex2eConfirm");
    expect(js).toContain("log-filter.mjs");
  });
  it("CSS styles the card", () => {
    expect(read("styles/_live.css")).toContain(".ex2e-live-log-card");
  });
});
