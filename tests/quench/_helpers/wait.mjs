// tests/quench/_helpers/wait.mjs
// Shared polling and chat-cleanup helpers for the Quench batches.

/** Poll `predicate` until it returns a truthy value (returned), or throw on timeout. */
export async function waitFor(predicate, { timeoutMs = 8000, intervalMs = 50 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ok = await predicate();
    if (ok) return ok;
    await new Promise(r => setTimeout(r, intervalMs));
  }
  throw new Error(`waitFor: predicate never returned truthy within ${timeoutMs}ms`);
}

/** Delete every chat message created after `beforeIds` (a Set of ids) was taken. */
export async function deleteNewMessages(beforeIds) {
  const ids = game.messages.filter(m => !beforeIds.has(m.id)).map(m => m.id);
  if (ids.length) await ChatMessage.deleteDocuments(ids);
}
