// module/live/homing-claim.mjs
// Single-fire guard for the Homing re-attack. Two clients can click the same entry at once, before
// either has seen the other's "homing.done" event. The active GM holds the set of claimed entries.
// A click asks the GM; the first request wins, the later ones are denied. The socket is an argument
// so Vitest can fake it. Trust model is the same as transport.mjs.

import { SOCKET_NAME, LIVE_ACTION } from "./transport.mjs";

const KIND_REQUEST = "homingClaim";
const KIND_RESULT = "homingClaimResult";

/**
 * @param {{ selfId: string, activeGM: () => ({id: string}|null), emit: (msg: object, opts?: {recipients: string[]}) => void,
 *           timeoutMs?: number }} deps
 */
export function createHomingClaims({ selfId, activeGM, emit, timeoutMs = 4000 }) {
  const claimed = new Set();     // GM side
  const pending = new Map();     // clicker side: requestId -> resolve
  let counter = 0;

  const take = entryId => {
    if (claimed.has(entryId)) return false;
    claimed.add(entryId);
    return true;
  };

  return {
    /** Resolves true when this client may fire. With no GM, or no answer in time, the local tracker decides. */
    async claim(entryId) {
      const gm = activeGM();
      if (!gm) return true;
      if (gm.id === selfId) return take(entryId);
      const requestId = `${selfId}-${++counter}`;
      return new Promise(resolve => {
        const timer = setTimeout(() => { pending.delete(requestId); resolve(true); }, timeoutMs);
        pending.set(requestId, granted => { clearTimeout(timer); resolve(granted); });
        emit({ action: LIVE_ACTION, kind: KIND_REQUEST, entryId, requestId, fromUserId: selfId }, { recipients: [gm.id] });
      });
    },
    /** Feed every socket message here. Handles requests (active GM) and replies (clicker). */
    receive(msg) {
      if (msg?.action !== LIVE_ACTION) return;
      if (msg.kind === KIND_REQUEST) {
        if (activeGM()?.id !== selfId) return;
        emit({
          action: LIVE_ACTION, kind: KIND_RESULT, requestId: msg.requestId, entryId: msg.entryId,
          granted: take(msg.entryId), targetUserId: msg.fromUserId,
        }, { recipients: [msg.fromUserId] });
      } else if (msg.kind === KIND_RESULT) {
        if (msg.targetUserId !== selfId) return;
        const resolve = pending.get(msg.requestId);
        pending.delete(msg.requestId);
        resolve?.(!!msg.granted);
      }
    },
    reset() { claimed.clear(); },
  };
}

export { SOCKET_NAME };
