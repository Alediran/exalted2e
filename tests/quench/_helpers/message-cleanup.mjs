// tests/quench/_helpers/message-cleanup.mjs
// Automatic chat-message cleanup around every test of a Quench batch.
// sweep() does not delete chat messages, so tests used to snapshot and delete
// them by hand. withMessageCleanup() does it for the whole batch instead.
import { deleteNewMessages } from "./wait.mjs";

/** Pure: ids in `currentIds` that are not in the `beforeIds` Set. */
export function idsToDelete(currentIds, beforeIds) {
  return [...currentIds].filter(id => !beforeIds.has(id));
}

/**
 * Wrap a Quench batch function. When the batch registers, add a root-level
 * beforeEach (snapshot message ids) and afterEach (delete messages created
 * since). Uses the context hooks when present, else the root suite's.
 */
export function withMessageCleanup(fn) {
  return function batchWithMessageCleanup(context) {
    const addBefore = context?.beforeEach ?? this?.beforeEach?.bind(this);
    const addAfter  = context?.afterEach  ?? this?.afterEach?.bind(this);
    if (typeof addBefore === "function" && typeof addAfter === "function") {
      let before = null;
      addBefore(() => {
        // OFF by default while a full-suite regression is being traced.
        // Set `globalThis.EX2E_MESSAGE_CLEANUP = true` in the console to turn it on.
        if (globalThis.EX2E_MESSAGE_CLEANUP !== true || typeof game === "undefined" || !game?.messages) { before = null; return; }
        before = new Set(game.messages.map(m => m.id));
      });
      addAfter(async () => {
        if (!before || typeof game === "undefined" || !game?.messages) return;
        const snapshot = before;
        before = null;
        try { await deleteNewMessages(snapshot); }
        catch (err) { console.warn("exalted2e Quench: message cleanup failed", err); }
      });
    }
    return fn.call(this, context);
  };
}
