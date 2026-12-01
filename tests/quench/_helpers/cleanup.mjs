/**
 * Per-test cleanup registry. Append-only stack swept in reverse so that
 * embedded children delete before their parents and arbitrary teardown
 * callbacks (e.g., function-stub restoration) run last-in-first-out.
 *
 * Wire each Quench batch's `afterEach(sweep)` to flush the stack between
 * tests. Failures during sweep are logged and swallowed — sweep keeps
 * going so a single bad doc doesn't strand the rest.
 */

const stack = []; // entries: { kind: "doc", doc } | { kind: "fn", fn }

/**
 * Queue a Foundry document for `doc.delete()` during sweep.
 * Returns the same `doc` so call-sites can chain: `return register(doc);`.
 */
export function register(doc) {
  if (doc) stack.push({ kind: "doc", doc });
  return doc;
}

/**
 * Queue an arbitrary teardown callback. Useful for restoring monkey-patched
 * functions (e.g., ExaltedRoll.rollPool) without leaking state across tests.
 */
export function cleanupOnAfter(fn) {
  if (typeof fn === "function") stack.push({ kind: "fn", fn });
}

/**
 * True while `doc` and every parent of it are still in their collections.
 * A document that something else already deleted (a cascade, a game hook, an
 * earlier cleanup) must not be deleted again: the server refuses with
 * "<Type> <id> does not exist in <collection>", and Foundry shows that as an
 * error toast and a console error even though sweep() swallows the throw.
 * Synthetic token actors have no collection of their own, so they pass.
 */
export function isLive(doc) {
  for (let d = doc; d; d = d.parent) {
    if (d.isToken) continue;
    const col = d.collection;
    if (col?.has && d.id && !col.has(d.id)) return false;
  }
  return true;
}

/**
 * Foundry does not wait for hook callbacks. A delete hook (deleteCombat, the
 * flux updateActor hook) starts async work and returns at once, so a sweep that
 * goes on to delete the actors makes that work hit "does not exist" errors.
 * The Quench entry file (index.mjs) registers waiters here; sweep() runs them
 * at the right moment. This file imports no module code, so Vitest can load it.
 *
 *   beforeSweep        runs once before the first delete
 *   afterCombatDelete  runs after a Combat document was deleted
 */
const settlers = { beforeSweep: [], afterCombatDelete: [] };

/** Register a waiter for a sweep moment. */
export function addSettler(when, fn) {
  if (settlers[when] && typeof fn === "function") settlers[when].push(fn);
}

async function runSettlers(when) {
  for (const fn of settlers[when] ?? []) {
    try { await fn(); }
    catch (err) { console.warn(`exalted2e | quench cleanup: waiter "${when}" failed`, err); }
  }
}

/**
 * Drain the stack in reverse order. Per-entry errors are caught and logged.
 */
export async function sweep() {
  if (stack.length) await runSettlers("beforeSweep");
  while (stack.length) {
    const entry = stack.pop();
    try {
      if (entry.kind === "doc") {
        if (entry.doc?.delete && isLive(entry.doc)) {
          await entry.doc.delete();
          if (entry.doc.documentName === "Combat") await runSettlers("afterCombatDelete");
        }
      } else {
        await entry.fn();
      }
    } catch (err) {
      console.warn("exalted2e | quench cleanup failed", entry, err);
    }
  }
}
