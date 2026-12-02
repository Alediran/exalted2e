import { describe, it, expect } from "vitest";
import { parseCharmBlock, parseNpcBlock } from "../../module/helpers/text-importer.mjs";

const charm = (type, duration) =>
  parseCharmBlock(`Test Charm\nCost: 3m\nType: ${type}\nDuration: ${duration}\nKeywords: None`);

describe("parseCharmBlock type normalization", () => {
  it.each([
    ["Reflexive (Step 1)", "reflexive"],
    ["Extra Action", "extraAction"],
    ["Simple", "simple"],
    ["Supplemental", "supplemental"],
    ["Permanent", "permanent"],
    ["Shintai", "shintai"],
    ["Mystery", "supplemental"],
  ])("%s -> %s", (raw, expected) => {
    expect(charm(raw, "Instant").charmType).toBe(expected);
  });
});

describe("parseCharmBlock duration normalization", () => {
  it.each([
    ["Instant", "instant"],
    ["Until next action", "untilNextAction"],
    ["One Scene", "oneScene"],
    ["Scene", "oneScene"],
    ["One day", "oneDay"],
    ["One week", "oneWeek"],
    ["One month", "oneMonth"],
    ["One season", "oneSeason"],
    ["Indefinite", "indefinite"],
    ["Until calibration", "untilCalibration"],
    ["Permanent", "permanent"],
    ["Whenever", "instant"],
  ])("%s -> %s", (raw, expected) => {
    expect(charm("Simple", raw).duration).toBe(expected);
  });
});

describe("parseNpcBlock health levels", () => {
  const base = "Iron God\nEssence 3  Willpower 7  Motes 60/70\n";

  it("counts each wound-penalty token", () => {
    const npc = parseNpcBlock(base + "Health Levels: -0, -1, -1, -1, -2, -4, Inc");
    expect(npc.healthLevels ?? npc.health?.levels ?? npc.health).toBeDefined();
    const levels = JSON.stringify(npc);
    expect(levels).toContain("\"zero\":1");
    expect(levels).toContain("\"one\":3");
    expect(levels).toContain("\"two\":1");
    expect(levels).toContain("\"four\":1");
  });

  it("accepts the unicode minus sign", () => {
    const npc = parseNpcBlock(base + "Health: −0 −1 −1 −2 −2 −4");
    const levels = JSON.stringify(npc);
    expect(levels).toContain("\"one\":2");
    expect(levels).toContain("\"two\":2");
  });

  it("zeroes unlisted levels once any token matches", () => {
    const npc = parseNpcBlock(base + "Health: -0, -0, -0");
    const levels = JSON.stringify(npc);
    expect(levels).toContain("\"zero\":3");
    expect(levels).toContain("\"one\":0");
    expect(levels).toContain("\"four\":0");
  });

  it("keeps defaults when no token parses", () => {
    const npc = parseNpcBlock(base + "Health: unknown");
    const levels = JSON.stringify(npc);
    expect(levels).toContain("\"zero\":1");
    expect(levels).toContain("\"one\":2");
  });
});
