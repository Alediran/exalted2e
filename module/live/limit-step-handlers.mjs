// module/live/limit-step-handlers.mjs
// Foundry-only handlers for the ephemeral Limit Break and Act of Villainy steps. Each runs on the client of
// whoever answered the prompt (an owner of the actor, or a GM), so the writes to that actor are allowed and
// no GM relay is needed. Every handler returns a JSON-safe value: { skipped }, { missing } or { done, ... }.
// The work itself is in combat/limit-break-steps.mjs and combat/villainy-steps.mjs, shared with the chat cards.

import { performLimitBreak } from "../combat/limit-break-steps.mjs";
import { performVillainyRoll } from "../combat/villainy-steps.mjs";
import { resolveCardActor } from "../helpers/card-state.mjs";

/** The actor for this answering user, or null (and a warning when it is not theirs). */
function ownedActor(id) {
  const actor = resolveCardActor(id);
  if (!actor) return null;
  if (!actor.isOwner) {
    ui.notifications.warn(game.i18n.localize("EX2E.NotOwner"));
    return null;
  }
  return actor;
}

/** Full Break or Partial Control. */
export async function limitBreakHandler({ event, choice }) {
  if (choice !== "full" && choice !== "partial") return { skipped: true };
  const { actorId, virtueFlawId, virtueRating } = event.payload.stepInput;
  const actor = ownedActor(actorId);
  if (!actor) return { missing: true };
  const out = await performLimitBreak({ actor, choice, virtueFlawId, virtueRating });
  return { done: true, choice: out.choice, willpowerGained: out.willpowerGained };
}

/** Roll the Act of Villainy pool and lower Limit, or skip. */
export async function villainyHandler({ event, choice }) {
  if (choice !== "roll") return { skipped: true };
  const { actorId, actorName, pool, stunt } = event.payload.stepInput;
  const actor = ownedActor(actorId);
  if (!actor) return { missing: true };
  const out = await performVillainyRoll({ actor, pool, stunt, actorName });
  return { done: true, ...out };
}
