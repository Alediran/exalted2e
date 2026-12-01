import { describe, it, expect, vi } from "vitest";
import { idsToDelete, withMessageCleanup } from "./_helpers/message-cleanup.mjs";

describe("idsToDelete", () => {
  it("returns only ids missing from the before-Set", () => {
    expect(idsToDelete(["a", "b", "c"], new Set(["a", "c"]))).toEqual(["b"]);
  });
  it("returns nothing when no ids are new", () => {
    expect(idsToDelete(["a"], new Set(["a", "z"]))).toEqual([]);
  });
  it("returns every id for an empty snapshot", () => {
    expect(idsToDelete(new Set(["a", "b"]), new Set())).toEqual(["a", "b"]);
  });
});

describe("withMessageCleanup", () => {
  it("registers root hooks from the context and runs the batch with context and this", () => {
    const hooks = [];
    const context = { beforeEach: f => hooks.push(["before", f]), afterEach: f => hooks.push(["after", f]) };
    const root = {};
    const fn = vi.fn(function () { return this; });
    const result = withMessageCleanup(fn).call(root, context);
    expect(hooks.map(h => h[0])).toEqual(["before", "after"]);
    expect(fn).toHaveBeenCalledWith(context);
    expect(result).toBe(root);
  });

  it("falls back to the root suite hooks", () => {
    const hooks = [];
    const root = { beforeEach(f) { hooks.push(f); }, afterEach(f) { hooks.push(f); } };
    withMessageCleanup(() => {}).call(root, {});
    expect(hooks).toHaveLength(2);
  });

  it("hooks are no-ops when game is undefined", async () => {
    const hooks = [];
    const context = { beforeEach: f => hooks.push(f), afterEach: f => hooks.push(f) };
    withMessageCleanup(() => {}).call({}, context);
    await hooks[0]();
    await expect(hooks[1]()).resolves.toBeUndefined();
  });

  it("deletes only new messages and swallows errors", async () => {
    const hooks = [];
    const deleted = [];
    const msgs = [{ id: "old" }];
    globalThis.game = { messages: { map: f => msgs.map(f), filter: f => msgs.filter(f) } };
    globalThis.ChatMessage = { deleteDocuments: async ids => { deleted.push(...ids); } };
    globalThis.EX2E_MESSAGE_CLEANUP = true;   // the cleanup is off unless this flag is set
    try {
      withMessageCleanup(() => {}).call({}, { beforeEach: f => hooks.push(f), afterEach: f => hooks.push(f) });
      await hooks[0]();
      msgs.push({ id: "new" });
      await hooks[1]();
      expect(deleted).toEqual(["new"]);

      await hooks[0]();
      msgs.push({ id: "boom" });
      globalThis.ChatMessage.deleteDocuments = async () => { throw new Error("x"); };
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      await expect(hooks[1]()).resolves.toBeUndefined();
      expect(warn).toHaveBeenCalled();
      warn.mockRestore();
    } finally {
      delete globalThis.game;
      delete globalThis.ChatMessage;
      delete globalThis.EX2E_MESSAGE_CLEANUP;
    }
  });

  it("does nothing while the EX2E_MESSAGE_CLEANUP flag is not set", async () => {
    const hooks = [];
    const deleted = [];
    const msgs = [{ id: "old" }];
    globalThis.game = { messages: { map: f => msgs.map(f), filter: f => msgs.filter(f) } };
    globalThis.ChatMessage = { deleteDocuments: async ids => { deleted.push(...ids); } };
    try {
      withMessageCleanup(() => {}).call({}, { beforeEach: f => hooks.push(f), afterEach: f => hooks.push(f) });
      await hooks[0]();
      msgs.push({ id: "new" });
      await hooks[1]();
      expect(deleted).toEqual([]);
    } finally {
      delete globalThis.game;
      delete globalThis.ChatMessage;
    }
  });
});
