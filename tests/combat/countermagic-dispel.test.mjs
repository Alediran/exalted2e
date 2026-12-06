import { vi, describe, it, expect, afterEach } from "vitest";
import { emitDispelSpellEffect } from "../../module/helpers/countermagic-helpers.mjs";

const origUser = game.user;
const origActors = game.actors;

afterEach(() => {
  game.user = origUser;
  game.actors = origActors;
  delete game.users;
  delete game.socket;
  vi.clearAllMocks();
});

describe("emitDispelSpellEffect", () => {
  it("as GM deletes the effect directly", async () => {
    const del = vi.fn().mockResolvedValue();
    game.user = { isGM: true };
    game.actors = { get: vi.fn().mockReturnValue({ effects: { get: vi.fn().mockReturnValue({ delete: del }) } }) };
    await expect(emitDispelSpellEffect("a1", "e1")).resolves.toBe(true);
    expect(game.actors.get).toHaveBeenCalledWith("a1");
    expect(del).toHaveBeenCalled();
  });

  it("as GM tolerates a missing actor or effect", async () => {
    game.user = { isGM: true };
    game.actors = { get: vi.fn().mockReturnValue(undefined) };
    await expect(emitDispelSpellEffect("a1", "e1")).resolves.toBe(true);
    game.actors = { get: vi.fn().mockReturnValue({ effects: { get: () => undefined } }) };
    await expect(emitDispelSpellEffect("a1", "e1")).resolves.toBe(true);
  });

  it("as a player with no active GM warns and returns false", async () => {
    game.user = { isGM: false };
    game.users = [{ id: "g1", isGM: true, active: false }, { id: "p1", isGM: false, active: true }];
    game.socket = { emit: vi.fn() };
    await expect(emitDispelSpellEffect("a1", "e1")).resolves.toBe(false);
    expect(ui.notifications.warn).toHaveBeenCalledWith("EX2E.CountermagicNoGMOnline");
    expect(game.socket.emit).not.toHaveBeenCalled();
  });

  it("as a player emits a socket message targeted at the first active GM", async () => {
    game.user = { isGM: false };
    game.users = [{ id: "g1", isGM: true, active: false }, { id: "g2", isGM: true, active: true }];
    game.socket = { emit: vi.fn() };
    await expect(emitDispelSpellEffect("a1", "e1")).resolves.toBe(true);
    expect(game.socket.emit).toHaveBeenCalledWith("system.exalted2e",
      { action: "dispelSpellEffect", actorId: "a1", effectId: "e1", targetGmId: "g2" });
  });
});
