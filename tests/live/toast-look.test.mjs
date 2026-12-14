import { describe, it, expect } from "vitest";
import fs from "node:fs";

const css = fs.readFileSync("styles/_live.css", "utf8");
const host = fs.readFileSync("module/live/ui/toast-host.mjs", "utf8");

describe("toast look", () => {
  it("toast host sets a family and an icon", () => {
    expect(host).toContain("dataset.family");
    expect(host).toContain("ex2e-live-toast-icon");
    expect(host).toContain("entryIcon");
  });
  it("toasts share the log family edge colors", () => {
    for (const f of ["attack", "charm", "roll", "status"]) {
      expect(css).toContain(`.ex2e-live-toast[data-family="${f}"]`);
    }
    expect(css).toContain("border-left: 3px solid var(--ex2e-log-edge)");
  });
  it("no literal reds remain in the stylesheets", () => {
    for (const f of ["_actor.css", "_hud.css", "_items.css", "_components.css"]) {
      expect(fs.readFileSync(`styles/${f}`, "utf8")).not.toContain("--ex2e-dmg-lethal, #c0392b");
    }
  });
});
