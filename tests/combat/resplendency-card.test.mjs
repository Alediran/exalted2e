// tests/combat/resplendency-card.test.mjs
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

vi.mock("../../module/rolls/exalted-roll.mjs", () => ({ ExaltedRoll: vi.fn() }));

import { activateResplendency } from "../../module/combat/resplendency.mjs";

const enrichHTML = vi.fn(async html => `<p data-enriched>${html}</p>`);

function makeSetup() {
  const actor = {
    name: "Q Sidereal",
    system: { splat: { sidereal: { paradox: 0 } } },
    update: vi.fn().mockResolvedValue(undefined),
    createEmbeddedDocuments: vi.fn().mockResolvedValue([]),
  };
  const destiny = {
    id: "d1", parent: actor,
    system: { ended: false, endurance: { value: 5 } },
    update: vi.fn().mockResolvedValue(undefined),
  };
  const resplendency = {
    id: "r1", name: "Q Power", img: null,
    system: {
      enduranceCost: 1, paradoxDice: 0, college: "the_captain", keyword: "",
      isStatBonus: false, changes: [],
      description: "<p>Default</p>", descriptions: { es: "<p>Spanish</p>" },
    },
  };
  return { actor, destiny, resplendency };
}

beforeEach(() => {
  vi.clearAllMocks();
  foundry.applications.ux = { TextEditor: { implementation: { enrichHTML } } };
  game.exalted2e = { EX2E: { siderealColleges: {} } };
});
afterEach(() => {
  delete foundry.applications.ux;
  delete game.exalted2e;
  delete game.i18n.lang;
});

describe("activateResplendency card description", () => {
  const lastContext = () => foundry.applications.handlebars.renderTemplate.mock.calls.at(-1)[1];

  it("passes enriched HTML relative to the resplendency", async () => {
    const { destiny, resplendency } = makeSetup();
    expect(await activateResplendency(resplendency, destiny)).toBe(true);
    expect(enrichHTML).toHaveBeenCalledWith("<p>Default</p>", { relativeTo: resplendency });
    expect(lastContext().description).toBe("<p data-enriched><p>Default</p></p>");
  });

  it("enriches the override for the current language", async () => {
    game.i18n.lang = "es";
    const { destiny, resplendency } = makeSetup();
    await activateResplendency(resplendency, destiny);
    expect(enrichHTML).toHaveBeenCalledWith("<p>Spanish</p>", { relativeTo: resplendency });
  });
});
