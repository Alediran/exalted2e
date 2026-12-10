// module/live/resist-step-handlers.mjs
// Foundry-only handlers for the ephemeral resist steps. Each runs on the client of whoever answered
// the prompt (an owner of the resisting actor, or a GM), so the writes to that actor are allowed.
// Every handler returns a JSON-safe value for the flow owner: { skipped }, { missing }, { done, ... } or null.
// The work itself is in combat/resist-steps.mjs, shared with the chat-card buttons.

import { performStatusResist, performHazardResist } from "../combat/resist-steps.mjs";
import { resolveCardActor } from "../helpers/card-state.mjs";

/** The resisting actor for this answering user, or null (and a warning when it is not theirs). */
function resistingActor(id) {
  const actor = resolveCardActor(id);
  if (!actor) return null;
  if (!actor.isOwner) {
    ui.notifications.warn(game.i18n.localize("EX2E.NotOwner"));
    return null;
  }
  return actor;
}

/** Roll the status resist, or skip. */
export async function statusResistHandler({ event, choice }) {
  if (choice !== "roll") return { skipped: true };
  const { targetActorId, status, onFail, resistPool, resistDice } = event.payload.stepInput;
  const target = resistingActor(targetActorId);
  if (!target) return { missing: true };
  const out = await performStatusResist({ target, status, onFail, resistPool, storedDice: resistDice });
  return { done: true, ...out };
}

/** Roll the hazard resistance, or skip. A closed roll dialog returns null: the flow asks again. */
export async function hazardResistHandler({ event, choice }) {
  if (choice !== "roll") return { skipped: true };
  const { actorId, hazardName, damagePool, traumaType, difficulty } = event.payload.stepInput;
  const actor = resistingActor(actorId);
  if (!actor) return { missing: true };
  const out = await performHazardResist({ actor, damagePool, traumaType, difficulty, hazardName });
  return out ? { done: true, ...out } : null;
}
