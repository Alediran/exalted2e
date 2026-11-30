import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function filesUnder(dir, exts) {
  return fs.readdirSync(path.join(ROOT, dir), { recursive: true })
    .map(String)
    .filter(f => exts.some(e => f.endsWith(e)))
    .map(f => path.join(dir, f));
}
const read = rel => fs.readFileSync(path.join(ROOT, rel), "utf8");

// i18n keys whose messages moved to module/helpers/notice-cards.mjs. Only
// the registry (and hazard-math, which owns HazardDamageMsg) may name them.
const NOTICE_TEXT_KEYS = [
  "AimFullyBanked", "PatternBiteFallback", "IllusionDisbelievedSuccess", "IllusionHolds",
  "GremlinConverted", "ResplendentEndedChat", "ResistanceSpentWP", "ResplendentDonChat",
  "ResplendentShuckChat", "AnimaPowerAutoActivated", "AnimaPowerDeactivated",
  "AnimaPowerActivated", "TrainingStarted", "TrainingCompleted", "ShapingInterrupted",
  "ShapingInterruptedBy", "HazardImmune", "HazardResisted", "HazardDamageMsg",
  "StatusResistAutoFail", "CircleXPAwarded", "CircleRestComplete", "BlasphemyNoCelestials",
  "BlasphemySensingSuccess", "BlasphemySensingFailure",
];
const ALLOWED = new Set([
  path.join("module", "helpers", "notice-cards.mjs"),
  path.join("module", "data", "region-behaviors", "hazard-math.mjs"),
]);

describe("Phase 3: notices go through the shared card shell", () => {
  const moduleFiles = filesUnder("module", [".mjs"]);

  for (const key of NOTICE_TEXT_KEYS) {
    it(`"EX2E.${key}" is only used by the notice registry`, () => {
      const users = moduleFiles.filter(f => !ALLOWED.has(f) && read(f).includes(`"EX2E.${key}"`));
      expect(users).toEqual([]);
    });
  }

  it("no module, template or stylesheet uses the old generic .ex2e-roll-card class", () => {
    const files = [
      ...moduleFiles,
      ...filesUnder("templates", [".hbs"]),
      ...filesUnder("styles", [".css"]),
    ];
    const users = files.filter(f => read(f).includes("ex2e-roll-card"));
    expect(users).toEqual([]);
  });

  it("no module posts a chat message whose content starts with <p>, <em> or <h2>", () => {
    const offenders = moduleFiles.filter(f =>
      /ChatMessage\.create\(\{[^}]*content:\s*`<(p|em|h2)[ >]/.test(read(f)));
    expect(offenders).toEqual([]);
  });

  it("the migrated inline cards keep their flags and hook classes", () => {
    expect(read("module/helpers/oath.mjs")).toContain("oathBinding");
    expect(read("module/hooks/chat-cards.mjs")).toContain("oathBotchApplied");
    expect(read("module/rolls/exalted-roll.mjs")).toContain("npcAttack");
    expect(read("module/rolls/exalted-roll.mjs")).toMatch(/sound:\s+CONFIG\.sounds\.dice/);
    expect(read("module/sheets/actor/npc-sheet.mjs")).toContain("itemId: item.id");
  });
});
