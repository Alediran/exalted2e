// module/live/area-step-handlers.mjs
// Foundry-only handlers for the ephemeral area steps. Each runs on the client of whoever answered the
// prompt (an owner of the target, or a GM), so the writes to that target are allowed.
// Return values are JSON-safe for the flow owner: { skipped }, { missing }, { done, ... } or null.
// The work itself is in combat/area-steps.mjs, shared with the chat-card buttons.

import { performAreaResist, performAreaApply, removeAreaTemplate } from "../combat/area-steps.mjs";
import { resolveCardActor } from "../helpers/card-state.mjs";

/** The target for this answering user, or null (and a warning when it is not theirs). */
function targetFor(id) {
  const actor = resolveCardActor(id);
  if (!actor) return null;
  if (!actor.isOwner) {
    ui.notifications.warn(game.i18n.localize("EX2E.DefenseNotAllowed"));
    return null;
  }
  return actor;
}

/** Roll the target's resist. The roll shows as a roll toast (no chat card). */
export async function areaResistHandler({ event, choice }) {
  if (choice !== "roll") return { skipped: true };
  const { targetId, areaResist } = event.payload.stepInput;
  const target = targetFor(targetId);
  if (!target) return { missing: true };
  const { successes, passed, result } = await performAreaResist({ target, areaResist });
  await result.present({ actor: target, speaker: ChatMessage.getSpeaker({ actor: target }) });
  return { done: true, successes, passed };
}

/** Apply this target's final damage through its applyDamage, or skip. Returns the data the Undo needs. */
export async function areaApplyHandler({ event, choice }) {
  if (choice !== "apply") return { skipped: true };
  const { targetId, damage, damageType } = event.payload.stepInput;
  const target = targetFor(targetId);
  if (!target) return { missing: true };
  const out = await performAreaApply({ target, damage, damageType });
  return out ? { done: true, ...out } : { done: true, none: true };
}

/** GM only: remove the template Region, or keep it. */
export async function areaTemplateHandler({ event, choice }) {
  if (choice !== "remove") return { skipped: true };
  if (!game.user?.isGM) {
    ui.notifications.warn(game.i18n.localize("EX2E.EffectGMOnlyRemoval"));
    return { missing: true };
  }
  const removed = await removeAreaTemplate({ regionId: event.payload.stepInput.regionId });
  return { done: true, removed };
}
