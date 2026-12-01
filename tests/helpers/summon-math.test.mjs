import { vi, describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { demonSummonOutcome } from "../../module/helpers/summon-math.mjs";

// vi.hoisted: vi.mock is hoisted above plain consts, so share state this way.
const rollResult = vi.hoisted(() => ({ successes: 0, botch: false }));
vi.mock("../../module/rolls/exalted-roll.mjs", () => ({
  ExaltedRoll: class MockExaltedRoll {
    constructor(opts) { this._opts = opts; }
    async evaluate() { return { ...rollResult }; }
  }
}));

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = rel => fs.readFileSync(path.join(ROOT, rel), "utf8");

describe("demonSummonOutcome", () => {
  it("a botch is its own state, even with successes reported", () => {
    expect(demonSummonOutcome({ successes: 0, difficulty: 3, isBotch: true }))
      .toEqual({ state: "botched", net: null, unit: null });
  });
  it("fewer successes than the difficulty fails", () => {
    expect(demonSummonOutcome({ successes: 2, difficulty: 3, isBotch: false }))
      .toEqual({ state: "failed", net: -1, unit: null });
  });
  it("meeting the difficulty binds for weeks", () => {
    expect(demonSummonOutcome({ successes: 3, difficulty: 3 })).toEqual({ state: "bound", net: 0, unit: "week" });
  });
  it("one extra success binds for months", () => {
    expect(demonSummonOutcome({ successes: 4, difficulty: 3 })).toEqual({ state: "bound", net: 1, unit: "month" });
  });
  it("two or more extra successes bind for years", () => {
    expect(demonSummonOutcome({ successes: 9, difficulty: 3 })).toEqual({ state: "bound", net: 6, unit: "year" });
  });
  it("defaults are safe", () => {
    expect(demonSummonOutcome()).toEqual({ state: "bound", net: 0, unit: "week" });
  });
});

describe("demonSummonFlow – botch wiring", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    foundry.applications.api.DialogV2.prompt.mockResolvedValue({ demonName: "Q Vulthir", circle: 1, bonusDice: 0 });
  });
  const actor = {
    name: "Q Caster",
    system: { attributes: { charisma: { value: 3 } }, abilities: { occult: { value: 3 } } },
  };

  it("a botched roll posts a botched card, not a plain failure", async () => {
    rollResult.successes = 0; rollResult.botch = true;
    const { demonSummonFlow } = await import("../../module/ui/demon-summon-flow.mjs");
    await demonSummonFlow(actor, { name: "Q Summon" });
    expect(foundry.applications.handlebars.renderTemplate).toHaveBeenCalledWith(
      expect.stringContaining("demon-summon-result.hbs"),
      expect.objectContaining({
        outcome: "botched", botched: true, bound: false,
        outcomeText: expect.stringContaining("EX2E.DemonSummonResultBotched"),
      })
    );
  }, 30000); // the first import() of the summon flow is slow under full-suite load

  it("a plain failure stays a failure", async () => {
    rollResult.successes = 1; rollResult.botch = false;
    const { demonSummonFlow } = await import("../../module/ui/demon-summon-flow.mjs");
    await demonSummonFlow(actor, { name: "Q Summon" });
    expect(foundry.applications.handlebars.renderTemplate).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ outcome: "failed", botched: false, bound: false,
        outcomeText: expect.stringContaining("EX2E.DemonSummonResultFailed") })
    );
  });
});

describe("demon-summon-result.hbs botch banner", () => {
  const src = read("templates/chat/demon-summon-result.hbs");
  it("has a botch branch with the Botch banner", () => {
    expect(src).toContain("{{else if botched}}");
    expect(src).toContain('state="botch" text=(localize "EX2E.CardBotch")');
  });
  it("the new key exists in en and es", () => {
    for (const lang of ["en", "es"]) {
      const json = JSON.parse(read(`lang/${lang}.json`));
      expect(json.EX2E?.DemonSummonResultBotched, lang).toEqual(expect.stringContaining("{demon}"));
    }
  });
});
