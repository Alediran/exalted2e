// module/live/attack-start.mjs
// Called by rollAttack right after the snapshot is built. Returns a handle when the attack runs
// as an ephemeral flow, or null when the chat card must be posted instead.

import { ephemeralAttackSupport } from "./attack-support.mjs";
import { runAttackFlow } from "./attack-flow.mjs";
import { postSoakOfferFor } from "../combat/attack-steps.mjs";
import { showDice, liveFormat, liveAudience } from "./gate.mjs";

/**
 * @param {{ actor: Actor, targetActor: Actor|null, attack: object, result: ExaltedRollResult, mode: object }} p
 * @returns {Promise<{ ephemeral: true } | null>}
 */
export async function startEphemeralAttack({ actor, targetActor, attack, result, mode }) {
  const live = game.exalted2e?.live;
  if (!live?.isEnabled?.()) {
    console.info("exalted2e | attack uses the chat card: ephemeralUi setting is off");
    return null;
  }

  const audiences = {
    attacker: liveAudience([actor]),
    // Prompts for the defender go only to the target's owners and the GMs, never to the attacker
    // (liveAudience adds the current user, which is right for toasts but wrong for a prompt).
    defender: targetActor ? (live.audienceForActors?.([targetActor]) ?? []) : [],
  };
  audiences.all = [...new Set([...audiences.attacker, ...audiences.defender])];

  const support = ephemeralAttackSupport(attack, {
    hasTarget:              !!targetActor,
    defenderResponders:     audiences.defender.length,
  });
  if (!support.supported) {
    console.info("exalted2e | attack uses the chat card:", support.reasons.join(", "));
    return null;
  }

  const deps = {
    live, t: liveFormat, selfId: game.user.id, showDice, audiences,
    autoApply: () => game.settings.get("exalted2e", "autoApplyDamage") === true,
    // The defender's per-mote post-soak spend: an offer, or null when the defender has nothing to spend.
    postSoakOffer: ({ attack: a, targetId, inputs }) => postSoakOfferFor({ attack: a, targetActor: game.actors.get(targetId), inputs }),
    canWrite: targetId => {
      const target = game.actors.get(targetId);
      return !!target && (game.user.isGM || target.testUserPermission(game.user, "OWNER"));
    },
  };
  // Detached: rollAttack returns at once, as it does when it posts the card.
  runAttackFlow(deps, { attack, diceRoll: result.foundryRoll }).catch(err =>
    console.error("exalted2e | ephemeral attack flow crashed", err));
  return { ephemeral: true };
}
