// relayCreateItems: spirit capture and binding give an ally an item. A player who does not own the ally goes through the GM.
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { relayCreateItems, relayDeleteItems } from "../../module/combat/foreign-writes-game.mjs";

const items = [{ _id: "abcdefghij123456", name: "Gift", type: "background", system: { value: 2 } }];
const origUsers = game.users, origSocket = game.socket;
beforeEach(() => { game.users = { activeGM: { id: "gm1" } }; game.socket = { emit: vi.fn() }; });
afterEach(() => { game.users = origUsers; game.socket = origSocket; });

describe("relayCreateItems", () => {
  it("creates the items here, keeping the ids, when the user owns the ally", async () => {
    const ally = { id: "a1", isOwner: true, createEmbeddedDocuments: vi.fn().mockResolvedValue(["made"]) };
    expect(await relayCreateItems(ally, items)).toEqual(["made"]);
    expect(ally.createEmbeddedDocuments).toHaveBeenCalledWith("Item", items, { keepId: true });
    expect(game.socket.emit).not.toHaveBeenCalled();
  });
  it("asks the active GM when the user does not own the ally", async () => {
    const ally = { id: "a2", isOwner: false, createEmbeddedDocuments: vi.fn() };
    expect(await relayCreateItems(ally, items)).toBeNull();
    expect(ally.createEmbeddedDocuments).not.toHaveBeenCalled();
    expect(game.socket.emit).toHaveBeenCalledWith("system.exalted2e",
      { action: "actorOp", op: "createItems", actorKey: "a2", args: { items }, targetGmId: "gm1" });
  });
});

describe("relayDeleteItems", () => {
  const ids = ["abcdefghij123456"];
  it("deletes here when the user owns the ally", async () => {
    const ally = { id: "a1", isOwner: true, deleteEmbeddedDocuments: vi.fn().mockResolvedValue(["gone"]) };
    expect(await relayDeleteItems(ally, ids)).toEqual(["gone"]);
    expect(game.socket.emit).not.toHaveBeenCalled();
  });
  it("asks the active GM when the user does not own the ally", async () => {
    const ally = { id: "a2", isOwner: false, deleteEmbeddedDocuments: vi.fn() };
    expect(await relayDeleteItems(ally, ids)).toBeNull();
    expect(ally.deleteEmbeddedDocuments).not.toHaveBeenCalled();
    expect(game.socket.emit).toHaveBeenCalledWith("system.exalted2e",
      { action: "actorOp", op: "deleteItems", actorKey: "a2", args: { ids }, targetGmId: "gm1" });
  });
});
