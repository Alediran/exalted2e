// module/live/gmpool-step-handlers.mjs
// Foundry-only handler for the ephemeral GM roll pool step. Runs on the client of whoever pressed Roll.
// Returns { actorId, successes } for the flow owner, { missing: true }, or null (asked again).
// The flow owner validates the answer (canRecordPoolRoll); the guard here only saves a wasted roll.

import { hasActorRolled } from "../helpers/gm-roll-pool.mjs";
import { computeGmRollPool } from "../dialogs/gm-roll-pool-dialog.mjs";
import { resolveUserActor } from "../helpers/targeting.mjs";
import { cardActorKeyId, resolveCardActor } from "../helpers/card-state.mjs";

/** The actor this user rolls as: selected token, else their character; when the pool lists actors and that one is not listed, the first listed actor they own. */
function actorFor(actorIds) {
  const picked = resolveUserActor();
  const list = Array.isArray(actorIds) && actorIds.length ? actorIds : null;
  if (picked && (!list || list.includes(cardActorKeyId(picked)))) return picked;
  if (!list) return null;
  return list.map(id => resolveCardActor(id)).find(a => a?.isOwner) ?? null;
}

export async function gmPoolRollHandler({ event, choice }) {
  if (choice !== "roll") return { missing: true };
  const { description, traits, actorIds, rolls } = event.payload.stepInput;
  const actor = actorFor(actorIds);
  if (!actor) {
    ui.notifications.warn(game.i18n.localize("EX2E.GmRollNoCharacter"));
    return null; // asked again: the user can select a token
  }
  const actorKey = cardActorKeyId(actor);
  if (hasActorRolled({ rolls }, actorKey)) {
    ui.notifications.warn(game.i18n.format("EX2E.GmRollAlreadyRolled", { name: actor.name }));
    return { missing: true };
  }
  const pool = computeGmRollPool(actor, traits ?? []);
  const { ExaltedRoll } = await import("../rolls/exalted-roll.mjs");
  const roll = new ExaltedRoll({ pool: Math.max(1, pool), flavor: description ?? "", actorName: actor.name });
  const result = await roll.evaluate();
  await result.present({ actor, speaker: ChatMessage.getSpeaker({ actor }) });
  return { actorId: actorKey, successes: result.successes ?? 0 };
}
