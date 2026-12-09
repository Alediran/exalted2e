// module/combat/foreign-writes-game.mjs
// Thin Foundry-facing wrapper over foreign-writes.mjs for call sites.

import { runOnOwner } from "./foreign-writes.mjs";
import { cardActorKeyId } from "../helpers/card-state.mjs";

/**
 * Run `local()` when this user owns `actor`; otherwise ask the active GM to run `op` with `args`.
 * @param {Actor} actor
 * @param {string} op     a key of ACTOR_OPS
 * @param {object} args
 * @param {() => Promise<any>} local
 */
export function relayActorOp(actor, op, args, local) {
  const g = globalThis.game;
  return runOnOwner({
    actor, actorKey: cardActorKeyId(actor), op, args, local,
    activeGM: g?.users?.activeGM ?? null,
    emit: payload => g.socket.emit("system.exalted2e", payload),
    warn: () => globalThis.ui?.notifications?.warn(g.i18n.localize("EX2E.ForeignWriteNoGm")),
  });
}

/**
 * Create items on an ally. The caller gives each item an `_id` (foundry.utils.randomID()) when it
 * needs to point at the new item, because a relayed create returns nothing.
 * @param {Actor} actor
 * @param {object[]} items
 */
export function relayDeleteItems(actor, ids) {
  return relayActorOp(actor, "deleteItems", { ids }, () => actor.deleteEmbeddedDocuments("Item", ids));
}

export function relayCreateItems(actor, items) {
  return relayActorOp(actor, "createItems", { items }, () => actor.createEmbeddedDocuments("Item", items, { keepId: true }));
}
