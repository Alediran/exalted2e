import { describe, it, expect, beforeEach } from "vitest";
import { ExaltedRoll, ExaltedRollResult } from "../../module/rolls/exalted-roll.mjs";

beforeEach(() => {
  globalThis.CONFIG = { ...(globalThis.CONFIG ?? {}), sounds: { dice: "dice.wav" } };
  foundry.applications.handlebars.renderTemplate.mockClear();
});

const lastTemplateData = () => foundry.applications.handlebars.renderTemplate.mock.calls.at(-1)[1];

describe("roll-result card data", () => {
  it("ExaltedRoll keeps the cardFamily option (default roll)", () => {
    expect(new ExaltedRoll({ pool: 3 }).cardFamily).toBe("roll");
    expect(new ExaltedRoll({ pool: 3, cardFamily: "combat" }).cardFamily).toBe("combat");
  });

  it("toMessage passes cardFamily, a title and hasNotes to the template", async () => {
    const res = new ExaltedRollResult([8, 10, 1], { pool: 3, flavor: "Lava", cardFamily: "combat" });
    await res.toMessage({});
    const data = lastTemplateData();
    expect(data.cardFamily).toBe("combat");
    expect(data.cardTitle).toBe("Lava");
    expect(data.hasNotes).toBe(true);            // one "1" was rolled
  });

  it("falls back to a localized title and roll family", async () => {
    const res = new ExaltedRollResult([8, 9], { pool: 2 });
    await res.toMessage({});
    const data = lastTemplateData();
    expect(data.cardFamily).toBe("roll");
    expect(data.cardTitle).toBe("EX2E.RollResultTitle");
    expect(data.hasNotes).toBe(false);
  });
});
