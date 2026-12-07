import { describe, it, expect, vi, beforeEach } from "vitest";
import { ExaltedItem } from "../../module/documents/item.mjs";

function fakeItem({ type, system }) {
  return { id: "i1", type, system, actor: { id: "a1", name: "Actor" },
    _postItemCard: ExaltedItem.prototype._postItemCard };
}

describe("ExaltedItem#sendToChat template data", () => {
  beforeEach(() => {
    foundry.applications.handlebars.renderTemplate.mockClear?.();
    ChatMessage.create = vi.fn().mockResolvedValue({});
    ChatMessage.getSpeaker = vi.fn(() => ({}));
    game.i18n.localize = vi.fn((k) => `L:${k}`);
    globalThis.CONFIG = { ...(globalThis.CONFIG ?? {}), Item: { typeLabels: { charm: "TYPE.Charm", destiny: "TYPE.Destiny" } } };
  });

  const dataOf = () => foundry.applications.handlebars.renderTemplate.mock.calls.at(-1)[1];

  it("charm gets localized charm labels and subtitle", async () => {
    const item = fakeItem({ type: "charm", system: { charmType: "simple", duration: "instant" } });
    await ExaltedItem.prototype.sendToChat.call(item);
    const d = dataOf();
    expect(d.cardFamily).toBe("charm");
    expect(d.charmTypeLabel).toMatch(/^L:/);
    expect(d.durationLabel).toMatch(/^L:/);
    expect(d.cardSubtitle).toBe("Actor · L:TYPE.Charm");
  });

  it("destiny with numeric duration does not throw and has empty labels", async () => {
    game.i18n.localize = vi.fn((k) => {
      if (typeof k !== "string") throw new Error("localize non-string");
      return `L:${k}`;
    });
    const item = fakeItem({ type: "destiny", system: { duration: 3 } });
    await expect(ExaltedItem.prototype.sendToChat.call(item)).resolves.toBeDefined();
    const d = dataOf();
    expect(d.charmTypeLabel).toBe("");
    expect(d.durationLabel).toBe("");
  });
});
