// tests/rolls/attack-card.test.mjs
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("../../module/rolls/attack-math.mjs", () => ({
  computeAttackOutcome: vi.fn(a => ({ echoed: a.id })),
}));

import { renderAttackCardContent, postAttackCard } from "../../module/rolls/attack-card.mjs";

describe("attack card", () => {
  let created;
  beforeEach(() => {
    created = [];
    globalThis.foundry = { applications: { handlebars: { renderTemplate: vi.fn(async (path, data) => `${path}|${JSON.stringify(data)}`) } } };
    globalThis.ChatMessage = {
      create: vi.fn(async data => { created.push(data); return { id: "m1", ...data }; }),
      getSpeaker: vi.fn(({ actor }) => ({ alias: actor.name })),
    };
    globalThis.CONFIG = { sounds: { dice: "dice.wav" } };
  });
  afterEach(() => { delete globalThis.foundry; delete globalThis.ChatMessage; delete globalThis.CONFIG; });

  it("renders attack-result.hbs with the computed outcome", async () => {
    const html = await renderAttackCardContent({ id: "x" });
    expect(html).toBe('systems/exalted2e/templates/chat/attack-result.hbs|{"echoed":"x"}');
  });

  it("posts the card with the roll, the dice sound, the speaker and the attack flag", async () => {
    const attack = { id: "x" };
    const result = { foundryRoll: { id: "roll" } };
    const msg = await postAttackCard({ actor: { name: "Ana" }, attack, result });
    expect(msg.id).toBe("m1");
    expect(created).toHaveLength(1);
    expect(created[0].rolls).toEqual([{ id: "roll" }]);
    expect(created[0].sound).toBe("dice.wav");
    expect(created[0].speaker).toEqual({ alias: "Ana" });
    expect(created[0].flags).toEqual({ exalted2e: { attack } });
    expect(created[0].content).toContain('"echoed":"x"');
  });
});
