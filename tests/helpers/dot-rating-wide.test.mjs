import { describe, it, expect, beforeAll } from "vitest";
import { registerHandlebarsHelpers } from "../../module/helpers/handlebars.mjs";
import { NpcData } from "../../module/data/actor/npc-data.mjs";

function helper(name) {
  return Handlebars.registerHelper.mock.calls.find(([n]) => n === name)?.[1];
}

describe("dotRating wide tracks", () => {
  beforeAll(() => registerHandlebarsHelpers());
  const render = (hash) => helper("dotRating")({ hash }).string;

  it("a track of 10 or fewer pips keeps the plain class", () => {
    const html = render({ name: "x", value: 3, max: 10 });
    expect(html).toContain('class="dot-rating"');
    expect(html).not.toContain("dot-rating--wide");
  });
  it("a track of more than 10 pips gets the wide class and still renders every pip", () => {
    const html = render({ name: "x", value: 3, max: 20 });
    expect(html).toContain('class="dot-rating dot-rating--wide"');
    expect(html.match(/class="dot /g)).toHaveLength(20);
    expect(html.match(/class="dot filled"/g)).toHaveLength(3);
  });
  it("a read-only wide track keeps both classes and has no data-name", () => {
    const html = render({ name: "x", value: 1, max: 15, readonly: true });
    expect(html).toContain("dot-rating--wide readonly");
    expect(html).not.toContain("data-name");
  });
});

describe("NpcData willpower limit", () => {
  it("the schema caps willpower value and max at 10", () => {
    const wp = NpcData.defineSchema().willpower.fields;
    expect(wp.value.options.max).toBe(10);
    expect(wp.max.options.max).toBe(10);
  });
  it("migrateData clamps older NPCs with willpower above 10", () => {
    const src = { willpower: { value: 18, max: 20 } };
    NpcData.migrateData(src);
    expect(src.willpower).toEqual({ value: 10, max: 10 });
  });
  it("migrateData leaves valid willpower and missing willpower alone", () => {
    const ok = { willpower: { value: 4, max: 7 } };
    NpcData.migrateData(ok);
    expect(ok.willpower).toEqual({ value: 4, max: 7 });
    expect(() => NpcData.migrateData({})).not.toThrow();
  });
});

describe("NpcData temporal virtues", () => {
  it("migrateData starts the temporal track equal to the permanent virtues", () => {
    const src = { virtues: { compassion: 3, conviction: 2, temperance: 5, valor: 1 } };
    NpcData.migrateData(src);
    expect(src.virtuesCurrent).toEqual({ compassion: 3, conviction: 2, temperance: 5, valor: 1 });
  });
  it("migrateData keeps an existing temporal track", () => {
    const src = { virtues: { compassion: 3 }, virtuesCurrent: { compassion: 0 } };
    NpcData.migrateData(src);
    expect(src.virtuesCurrent).toEqual({ compassion: 0 });
  });
  it("the schema defines the four temporal virtue fields", () => {
    expect(Object.keys(NpcData.defineSchema().virtuesCurrent.fields))
      .toEqual(["compassion", "conviction", "temperance", "valor"]);
  });
});
