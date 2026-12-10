import { vi, describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { manseCardSubtitle } from "../../module/helpers/manse-geomancy.mjs";

vi.mock("../../module/rolls/exalted-roll.mjs", () => ({
  ExaltedRoll: class MockExaltedRoll {
    constructor(opts) { this._opts = opts; }
    async evaluate() { return { successes: 1, botch: false, toMessage: vi.fn(), present: vi.fn() }; }
  }
}));

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

describe("manseCardSubtitle", () => {
  it("joins manse and owner", () => {
    expect(manseCardSubtitle("Jade Spire", "Lyta")).toBe("Jade Spire · Lyta");
  });
  it("falls back to whichever part exists", () => {
    expect(manseCardSubtitle("Jade Spire", "")).toBe("Jade Spire");
    expect(manseCardSubtitle(undefined, "Lyta")).toBe("Lyta");
    expect(manseCardSubtitle("  ", null)).toBe("");
  });
});

describe("manse construction card names the manse", () => {
  beforeEach(() => vi.clearAllMocks());

  it("capping card context carries manseName and the joined subtitle", async () => {
    const { rollManseCapping } = await import("../../module/combat/manse-construction.mjs");
    const actor = { name: "Lyta", system: { attributes: {}, abilities: {} } };
    const manse = { name: "Jade Spire", parent: actor, system: {}, update: vi.fn() };
    await rollManseCapping(manse);
    expect(foundry.applications.handlebars.renderTemplate).toHaveBeenCalledWith(
      expect.stringContaining("manse-construction-card.hbs"),
      expect.objectContaining({ actorName: "Lyta", manseName: "Jade Spire", subtitle: "Jade Spire · Lyta" })
    );
  });

  it("template uses the subtitle with an actorName fallback", () => {
    const src = fs.readFileSync(path.join(ROOT, "templates/chat/manse-construction-card.hbs"), "utf8");
    expect(src).toContain("subtitle=(or subtitle actorName)");
  });
});
