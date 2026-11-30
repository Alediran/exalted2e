/**
 * card-proxy.mjs - pure checks for the actor-owner GM proxy.
 *
 * A user who owns an actor but did not post a card cannot update the card.
 * The click handler sends a socket request and the GM client runs the update
 * (Act of Villainy: "resolveActOfVillainy", Greater Sign: "reverseGreaterSign").
 * These helpers decide if the GM may run it. No Foundry globals here, so
 * Vitest can test it directly.
 */

import { maxPoolSuccesses } from "./gm-roll-pool.mjs";

const DOC_ID_RE = /^[A-Za-z0-9]{16}$/;
const isDocId = v => typeof v === "string" && DOC_ID_RE.test(v);

/** Shape check for the `resolveActOfVillainy` socket payload. */
export function isValidVillainyPayload(payload) {
  if (!payload || typeof payload !== "object") return false;
  return isDocId(payload.messageId)
    && isDocId(payload.userId)
    && Number.isInteger(payload.successes)
    && payload.successes >= 0;
}

/** Shape check for the `reverseGreaterSign` socket payload. */
export function isValidSignReversePayload(payload) {
  if (!payload || typeof payload !== "object") return false;
  return isDocId(payload.messageId) && isDocId(payload.userId);
}

/**
 * Decide if an Act of Villainy roll may be recorded on the card.
 * @param {object|null} record  the actOfVillainy flag
 * @param {{ userOwnsActor: boolean, successes: number }} opts
 * @returns {{ ok: true } | { ok: false, reason: string }}
 */
export function canResolveVillainy(record, { userOwnsActor, successes } = {}) {
  if (!record || typeof record !== "object") return { ok: false, reason: "no-record" };
  if (record.rolled) return { ok: false, reason: "already-rolled" };
  if (!userOwnsActor) return { ok: false, reason: "not-owner" };
  const dice = (Number(record.pool) || 0) + (Number(record.stunt) || 0);
  if (!Number.isInteger(successes) || successes < 0 || successes > maxPoolSuccesses(dice)) {
    return { ok: false, reason: "bad-successes" };
  }
  return { ok: true };
}

/**
 * Decide if a Greater Sign activation may be reversed.
 * @param {object|null} record  the signActivation flag
 * @param {{ userOwnsActor: boolean, itemExists: boolean }} opts
 * @returns {{ ok: true } | { ok: false, reason: string }}
 */
export function canReverseSign(record, { userOwnsActor, itemExists } = {}) {
  if (!record || typeof record !== "object") return { ok: false, reason: "no-record" };
  if (record.reversed) return { ok: false, reason: "already-reversed" };
  if (!userOwnsActor) return { ok: false, reason: "not-owner" };
  if (!itemExists) return { ok: false, reason: "no-item" };
  return { ok: true };
}
