// tests/live/social-undo.test.mjs
// canUndo and undoEvent for the social kind, with a fake game.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const reverse = vi.fn().mockResolvedValue();
vi.mock("../../module/combat/social-steps.mjs", () => ({ reverseSocialAttack: (...a) => reverse(...a) }));
vi.mock("../../module/helpers/permissions.mjs", () => ({ ex2eCan: () => false }));

const { canUndo, undoEvent } = await import("../../module/live/undo.mjs");

const record = { actorId: "d1", defenderId: "d1", attackerId: "a1", resolution: null };
function setGame({ isGM = false, owns = [] } = {}) {
  const actor = id => ({ id, testUserPermission: () => owns.includes(id) });
  globalThis.game = {
    user: { id: "u1", isGM },
    actors: { get: id => actor(id) },
    i18n: { localize: k => k, format: (k, d) => `${k}|${JSON.stringify(d)}` },
  };
  globalThis.ui = { notifications: { warn: vi.fn(), error: vi.fn() } };
}
beforeEach(() => reverse.mockClear());
afterEach(() => { delete globalThis.game; delete globalThis.ui; });

describe("canUndo for social", () => {
  it("a GM may", () => { setGame({ isGM: true }); expect(canUndo({ kind: "social", record })).toBe(true); });
  it("an owner of both may", () => { setGame({ owns: ["d1", "a1"] }); expect(canUndo({ kind: "social", record })).toBe(true); });
  it("an owner of only one may not", () => {
    setGame({ owns: ["d1"] }); expect(canUndo({ kind: "social", record })).toBe(false);
    setGame({ owns: ["a1"] }); expect(canUndo({ kind: "social", record })).toBe(false);
  });
});

describe("undoEvent social", () => {
  it("reverses the attack and announces it", async () => {
    setGame({ isGM: true });
    const live = {
      undone: { isUndone: () => false, mark: vi.fn() },
      audienceForActors: vi.fn(() => ["gm"]),
      emit: vi.fn(async () => {}),
    };
    const ok = await undoEvent({ id: "e1", title: "Social", undo: { kind: "social", record } }, { live });
    expect(ok).toBe(true);
    expect(reverse).toHaveBeenCalledWith(record);
    expect(live.emit.mock.calls[0][0].display.lines).toEqual(["EX2E.LiveUndoneSocial|{}"]);
  });
});
