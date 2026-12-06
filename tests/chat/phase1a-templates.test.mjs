// tests/chat/phase1a-templates.test.mjs
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = f => fs.readFileSync(path.join(ROOT, "templates/chat", f), "utf8");

// template → hook classes that handlers / Quench tests select on
const MIGRATED = {
  "roll-result.hbs":               [],
  "item-card.hbs":                 ["btn-reverse-charm", "ex2e-item-card"],
  "charm-activation-combined.hbs": ["btn-reverse-charm", "ex2e-combined-card"],
  "spell-cast.hbs":                ["btn-reverse-spell", "ex2e-spell-cast-card"],
  "db-flux-card.hbs":              ["btn-apply-flux", "ex2e-db-flux-card", 'data-actor-id="{{actorId}}"', 'data-tier="{{tier}}"'],
};

describe("Phase 1a chat templates", () => {
  for (const [file, hooks] of Object.entries(MIGRATED)) {
    describe(file, () => {
      const src = read(file);
      it("uses the ex2eCard shell", () => expect(src).toContain("{{#ex2eCard"));
      it("no longer uses the old card root or pill button", () => {
        expect(src).not.toContain("ex2e-roll-card");
        expect(src).not.toMatch(/\bbtn-roll\b/);
      });
      it("keeps its handler / test hooks", () => {
        for (const h of hooks) expect(src, h).toContain(h);
      });
      it("styles every button with .ex2e-btn", () => {
        const buttons = src.match(/<button[^>]*>/g) ?? [];
        for (const b of buttons) expect(b, b).toMatch(/class="[^"]*\bex2e-btn\b/);
      });
    });
  }
});
