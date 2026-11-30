/**
 * gm-roll-pool.mjs - pure helpers for the GM roll pool card.
 *
 * The card record lives on `message.flags.exalted2e.gmRollPool`:
 *   { description, traits, traitLabels, traitList, difficulty, rolls: [] }
 * and, optionally, `actorIds: string[]` when the card is limited to a list.
 * Each roll row is { actorId, actorName, successes, pass }. `actorId` is the card key id (cardActorKeyId in card-state.mjs: the token id for an unlinked token, else the actor id). `actorIds` holds key ids too.
 *
 * No Foundry globals here, so Vitest can test it directly.
 */

const DOC_ID_RE = /^[A-Za-z0-9]{16}$/;

const isDocId = v => typeof v === "string" && DOC_ID_RE.test(v);

/** True when `actorId` already has a row on the card. */
export function hasActorRolled(record, actorId) {
  if (!actorId) return false;
  return (record?.rolls ?? []).some(r => r?.actorId === actorId);
}

/** True when a pending timestamp is younger than `ttlMs`. */
export function isPendingFresh(ts, now, ttlMs) {
  return typeof ts === "number" && now - ts >= 0 && now - ts < ttlMs;
}

/**
 * Decide how the Roll button looks for one viewer.
 * "rolled": the viewer's actor already has a row, or a roll is in flight.
 * "open": anything else (no actor, no record, not rolled yet).
 * @param {{ record?: object|null, actorId?: string|null, pending?: boolean }} args
 * @returns {"rolled"|"open"}
 */
export function gmPoolButtonState({ record = null, actorId = null, pending = false } = {}) {
  if (!record || !actorId) return "open";
  return hasActorRolled(record, actorId) || pending ? "rolled" : "open";
}

/** Highest legal success count for a pool: 10s count double, empty pool rolls 1 die. */
export function maxPoolSuccesses(pool) {
  return Math.max(1, Number(pool) || 0) * 2;
}

/**
 * Decide if a roll may be recorded on the card.
 * @param {object|null} record           the gmRollPool flag
 * @param {object}      opts
 * @param {string}      opts.actorId
 * @param {boolean}     opts.userOwnsActor
 * @param {number}      opts.successes
 * @param {number}      opts.maxSuccesses
 * @returns {{ ok: true } | { ok: false, reason: string }}
 */
export function canRecordPoolRoll(record, { actorId, userOwnsActor, successes, maxSuccesses } = {}) {
  if (!record || typeof record !== "object") return { ok: false, reason: "no-record" };
  if (typeof actorId !== "string" || !actorId) return { ok: false, reason: "no-actor" };
  if (Array.isArray(record.actorIds) && !record.actorIds.includes(actorId)) {
    return { ok: false, reason: "not-listed" };
  }
  if (!userOwnsActor) return { ok: false, reason: "not-owner" };
  if (hasActorRolled(record, actorId)) return { ok: false, reason: "already-rolled" };
  if (!Number.isInteger(successes) || successes < 0 || successes > maxSuccesses) {
    return { ok: false, reason: "bad-successes" };
  }
  return { ok: true };
}

/** Return a new record with one more roll row. `pass` is computed here, never trusted. */
export function appendPoolRoll(record, { actorId, actorName, successes }) {
  const pass = successes >= (record.difficulty ?? 1);
  return { ...record, rolls: [...(record.rolls ?? []), { actorId, actorName, successes, pass }] };
}

/** Shape check for the `recordGmPoolRoll` socket payload. */
export function isValidPoolRollPayload(payload) {
  if (!payload || typeof payload !== "object") return false;
  return isDocId(payload.messageId)
    && isDocId(payload.actorId)
    && isDocId(payload.userId)
    && Number.isInteger(payload.successes)
    && payload.successes >= 0;
}
