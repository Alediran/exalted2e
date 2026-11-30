// tests/helpers/enriched-item-description.test.mjs
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { enrichedItemDescription } from "../../module/helpers/localize-description.mjs";

const enrichHTML = vi.fn(async html => `<p data-enriched>${html}</p>`);

beforeEach(() => {
  enrichHTML.mockClear();
  foundry.applications.ux = { TextEditor: { implementation: { enrichHTML } } };
});
afterEach(() => {
  delete foundry.applications.ux;
  delete game.i18n.lang;
});

describe("enrichedItemDescription", () => {
  it("enriches the default description relative to the item", async () => {
    const item = { system: { description: "<p>Default</p>", descriptions: {} } };
    expect(await enrichedItemDescription(item)).toBe("<p data-enriched><p>Default</p></p>");
    expect(enrichHTML).toHaveBeenCalledWith("<p>Default</p>", { relativeTo: item });
  });

  it("prefers the override for game.i18n.lang", async () => {
    game.i18n.lang = "es";
    const item = { system: { description: "<p>Default</p>", descriptions: { es: "<p>Spanish</p>" } } };
    await enrichedItemDescription(item);
    expect(enrichHTML).toHaveBeenCalledWith("<p>Spanish</p>", { relativeTo: item });
  });

  it("returns '' without calling enrichHTML when there is no text", async () => {
    expect(await enrichedItemDescription({ system: { description: "" } })).toBe("");
    expect(await enrichedItemDescription(null)).toBe("");
    expect(enrichHTML).not.toHaveBeenCalled();
  });
});
