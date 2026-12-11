// module/live/social-step-handlers.mjs
// Foundry-only handlers for the ephemeral social steps. Each runs on the client of whoever answered the
// prompt (an owner of the defender, or a GM), so the writes to the defender are allowed.
// Return values are JSON-safe for the flow owner: { missing }, null (ask again), or the step result.
// The work itself is in combat/social-steps.mjs, shared with the chat-card buttons. Those functions skip
// the card reversed/resolution guards, so the flow calls each step once.

import {
  performSocialStep2, performSocialResist, performSocialAccept,
  performMotivationRefuse, performMotivationBreak, performDisbelieveRoll,
} from "../combat/social-steps.mjs";
import { resolveCardActor } from "../helpers/card-state.mjs";

/** The defender for this answering user, or null (and a warning when it is not theirs). */
function defenderFor(record) {
  const actor = resolveCardActor(record.defenderId);
  if (!actor) return null;
  if (!actor.isOwner) {
    ui.notifications.warn(game.i18n.localize("EX2E.NotOwnerSocial"));
    return null;
  }
  return actor;
}

/** Open the Step 2 dialog. A closed dialog or failed payment returns null: the flow asks again. */
export async function socialDefendHandler({ event }) {
  const { record } = event.payload.stepInput;
  const defender = defenderFor(record);
  if (!defender) return { missing: true };
  return await performSocialStep2({ record, defender });
}

/**
 * Resist (spend Willpower) or Accept (erosion, ablation, effects). A Motivation Break answers Refuse (spend
 * 1 permanent Willpower) or Break (the Motivation changes); those add the fields the Undo needs.
 */
export async function socialResolveHandler({ event, choice }) {
  const { record } = event.payload.stepInput;
  const defender = defenderFor(record);
  if (!defender) return { missing: true };
  if (choice === "refuse") {
    const out = await performMotivationRefuse({ record, defender });
    if (!out) { ui.notifications.warn(game.i18n.localize("EX2E.MotivationBreakNoPermWp")); return null; }
    return { resolution: out.resolution, defenderPermWpDelta: out.defenderPermWpDelta };
  }
  if (choice === "break") {
    const out = await performMotivationBreak({ record, defender });
    return { resolution: out.resolution, brokenInThisAttack: out.brokenInThisAttack, brokenFromMotivation: out.brokenFromMotivation };
  }
  if (choice === "resist") {
    const out = await performSocialResist({ record, defender });
    return out.failed ? null : { resolution: out.resolution };
  }
  const out = await performSocialAccept({ record, defender });
  return { resolution: out.resolution, appliedInfluenceEffectIds: out.appliedInfluenceEffectIds };
}

/** GM only: Roll Disbelieve against the newest Illusion effect on the defender, or Skip. */
export async function socialDisbelieveHandler({ event, choice }) {
  if (choice !== "roll") return { skipped: true };
  if (!game.user?.isGM) return { missing: true };
  const { record } = event.payload.stepInput;
  const defender = resolveCardActor(record.defenderId);
  const attacker = resolveCardActor(record.attackerId);
  if (!defender || !attacker) return { missing: true };
  const out = await performDisbelieveRoll({ defender, attacker });
  if (!out.found) ui.notifications.warn(game.i18n.localize("EX2E.NoIllusionAE"));
  return { done: true, found: out.found, disbelieved: out.disbelieved };
}
