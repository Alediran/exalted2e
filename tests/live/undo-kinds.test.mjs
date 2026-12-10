// tests/live/undo-kinds.test.mjs
// canUndo and undoEvent for the spell and sign kinds (Phase 10, Batch D), with a fake game.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const ex2eCan = vi.fn();
vi.mock("../../module/helpers/permissions.mjs", () => ({ ex2eCan: (...a) => ex2eCan(...a) }));
const reverseSign = vi.fn().mockResolvedValue();
vi.mock("../../module/sheets/actor/character-sheet.mjs", () => ({ _reverseGreaterSignActivation: (...a) => reverseSign(...a) }));

const { canUndo, undoEvent } = await import("../../module/live/undo.mjs");

const record = { actorId: "a1", spellId: "s1", spellName: "Dart", motesFromPrimary: 4, motesFromSecondary: 0, wpCommitted: 1 };
let actor;
function setGame({ isGM = false, owner = false } = {}) {
  actor = {
    id: "a1", name: "Ann",
    system: { willpower: { value: 2, max: 5 } },
    effects: [],
    items: { get: id => (id === "i1" ? { id: "i1" } : undefined) },
    recoverMotes: vi.fn().mockResolvedValue(),
    update: vi.fn().mockResolvedValue(),
    testUserPermission: vi.fn(() => owner),
  };
  globalThis.game = {
    user: { id: "u1", isGM },
    actors: { get: id => (id === "a1" ? actor : undefined) },
    i18n: { localize: k => k, format: (k, d) => `${k}|${JSON.stringify(d)}` },
  };
  globalThis.ui = { notifications: { warn: vi.fn(), error: vi.fn() } };
}
beforeEach(() => { ex2eCan.mockReset(); reverseSign.mockClear(); });
afterEach(() => { delete globalThis.game; delete globalThis.ui; });

describe("canUndo for spell and sign", () => {
  it("a GM may undo both", () => {
    setGame({ isGM: true });
    expect(canUndo({ kind: "spell", record })).toBe(true);
    expect(canUndo({ kind: "sign", record: { actorId: "a1", itemId: "i1" } })).toBe(true);
  });
  it("an owner may undo a spell cast", () => {
    setGame({ owner: true });
    expect(canUndo({ kind: "spell", record })).toBe(true);
  });
  it("a non-owner may not", () => {
    setGame({ owner: false });
    expect(canUndo({ kind: "spell", record })).toBe(false);
  });
  it("an owner may undo a sign only with the protected-effects permission", () => {
    setGame({ owner: true });
    ex2eCan.mockReturnValue(false);
    expect(canUndo({ kind: "sign", record: { actorId: "a1", itemId: "i1" } })).toBe(false);
    ex2eCan.mockReturnValue(true);
    expect(canUndo({ kind: "sign", record: { actorId: "a1", itemId: "i1" } })).toBe(true);
    expect(ex2eCan).toHaveBeenCalledWith("protectedEffects");
  });
});

describe("undoEvent", () => {
  const makeLive = () => ({
    undone: { isUndone: () => false, mark: vi.fn() },
    audienceForActors: vi.fn(() => ["gm", "u1"]),
    emit: vi.fn(async () => {}),
  });

  it("a spell undo refunds the ledger and announces it to the actor's audience", async () => {
    setGame({ isGM: true });
    const live = makeLive();
    const ok = await undoEvent({ id: "e1", title: "Dart", undo: { kind: "spell", record } }, { live });
    expect(ok).toBe(true);
    expect(actor.recoverMotes).toHaveBeenCalledWith(4, "peripheral");
    expect(actor.update).toHaveBeenCalledWith({ "system.willpower.value": 3 });
    expect(live.audienceForActors).toHaveBeenCalledWith([actor]);
    const f = live.emit.mock.calls[0][0];
    expect(f.type).toBe("undo.done");
    expect(f.display.lines[0]).toContain("EX2E.LiveUndoneSpell");
    expect(live.undone.mark).toHaveBeenCalledWith("e1");
  });

  it("a sign undo runs the Greater Sign reversal on the actor and item", async () => {
    setGame({ isGM: true });
    const live = makeLive();
    const ok = await undoEvent({ id: "e2", title: "Sign", undo: { kind: "sign", record: { actorId: "a1", itemId: "i1" } } }, { live });
    expect(ok).toBe(true);
    expect(reverseSign).toHaveBeenCalledWith(actor, { id: "i1" });
    expect(live.emit.mock.calls[0][0].display.lines[0]).toContain("EX2E.LiveUndoneSign");
  });

  it("a sign whose item is gone fails with a notification and emits nothing", async () => {
    setGame({ isGM: true });
    const live = makeLive();
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const ok = await undoEvent({ id: "e3", title: "Sign", undo: { kind: "sign", record: { actorId: "a1", itemId: "gone" } } }, { live });
    spy.mockRestore();
    expect(ok).toBe(false);
    expect(reverseSign).not.toHaveBeenCalled();
    expect(live.emit).not.toHaveBeenCalled();
    expect(ui.notifications.error).toHaveBeenCalled();
  });
});
