import { describe, it, expect, vi } from "vitest";
import { registerPresenter, getPresenter, _resetPresenters } from "../../module/live/presenters/registry.mjs";
import { chatCardPresenter } from "../../module/live/presenters/chat-card.mjs";

describe("presenter registry", () => {
  it("registers and returns presenters", () => {
    _resetPresenters();
    const p = { present: vi.fn() };
    registerPresenter("x", p);
    expect(getPresenter("x")).toBe(p);
  });
  it("throws for an unknown presenter", () => {
    _resetPresenters();
    expect(() => getPresenter("nope")).toThrow(/nope/);
  });
});

describe("chatCardPresenter", () => {
  it("runs the legacy callback and ignores the event", async () => {
    const legacy = vi.fn().mockResolvedValue("posted");
    await expect(chatCardPresenter.present(null, { legacy })).resolves.toBe("posted");
    expect(legacy).toHaveBeenCalledTimes(1);
  });
  it("does nothing without a legacy callback", async () => {
    await expect(chatCardPresenter.present(null, {})).resolves.toBeUndefined();
  });
});
