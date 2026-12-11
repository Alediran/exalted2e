// module/live/gmpool-start.mjs
// Called by GmRollPoolDialog#onConfirm where the chat card used to be posted. Returns true when the pool
// runs as an ephemeral flow (no card), or false when the caller must post the card.

import { runGmPoolFlow } from "./gmpool-flow.mjs";
import { liveFormat, liveFacade } from "./gate.mjs";

/**
 * Pure. Who is asked to roll. The card lets any user roll for their own actor, limited to `actorIds` when
 * that list is set; so: connected non-GM users, and with a non-empty list only those who own a listed actor.
 * @param {{ users: Array<{id:string,name:string,isGM:boolean,active:boolean}>, actorIds?: string[], ownsAny: (user:object) => boolean }} p
 */
export function gmPoolRecipients({ users, actorIds, ownsAny }) {
  const limited = Array.isArray(actorIds) && actorIds.length > 0;
  return (users ?? []).filter(u => u.active && !u.isGM && (!limited || ownsAny(u)));
}

/** Pure. The flow needs at least one user to ask. */
export function ephemeralGmPoolSupport({ recipientCount }) {
  const reasons = [];
  if (!(recipientCount > 0)) reasons.push("no-recipients");
  return { supported: reasons.length === 0, reasons };
}

/**
 * @param {object} record  the card record (description, traits, traitLabels, traitList, difficulty, rolls, actorIds?)
 * @param {{ recipientIds?: string[] }} [opts]  tests only: ask exactly these users instead of the rule above
 */
export async function startGmPoolFlow(record, { recipientIds = null } = {}) {
  const live = liveFacade();
  if (!live?.isEnabled?.()) return false;

  const { resolveCardActor } = await import("../helpers/card-state.mjs");
  const listed = (record.actorIds ?? []).map(id => resolveCardActor(id)).filter(Boolean);
  const users = game.users.contents.map(u => ({ id: u.id, name: u.name, isGM: u.isGM, active: u.active }));
  const recipients = recipientIds
    ? users.filter(u => recipientIds.includes(u.id))
    : gmPoolRecipients({
      users, actorIds: record.actorIds,
      ownsAny: u => listed.some(a => a.testUserPermission?.(game.users.get(u.id), "OWNER")),
    });
  const support = ephemeralGmPoolSupport({ recipientCount: recipients.length });
  if (!support.supported) {
    console.info("exalted2e | GM roll pool uses the chat card:", support.reasons.join(", "));
    return false;
  }

  // The board is for the GMs and the user who confirmed the dialog. Players see only their own roll toast.
  const board = [...new Set([...(live.audienceGMs?.() ?? []), game.user.id])];
  const deps = {
    live, t: liveFormat, selfId: game.user.id, recipients,
    audiences: { board },
    lookupActor: async (actorKey, userId) => {
      const actor = resolveCardActor(actorKey);
      if (!actor) return null;
      const user = game.users.get(userId);
      const { computeGmRollPool } = await import("../dialogs/gm-roll-pool-dialog.mjs");
      return {
        name: actor.name,
        userOwnsActor: !!(user && actor.testUserPermission(user, "OWNER")),
        pool: computeGmRollPool(actor, record.traits ?? []),
      };
    },
  };
  // Detached: the dialog closes at once, as it does when it posts the card.
  runGmPoolFlow(deps, { record: { ...record, rolls: [] } }).catch(err =>
    console.error("exalted2e | ephemeral GM pool flow crashed", err));
  return true;
}
