// module/live/social-start.mjs
// Called by rollSocialAttack where the chat card used to be posted. Returns true when the attack runs
// as an ephemeral flow (no card), or false when the caller must post the card.

import { ephemeralSocialSupport } from "./social-support.mjs";
import { runSocialFlow } from "./social-flow.mjs";
import { showDice, liveFormat, liveAudience, liveFacade } from "./gate.mjs";

/** @param {{ attacker: Actor, defender: Actor, record: object, rollResult: object, intentLabel: string }} p */
export async function startEphemeralSocialAttack({ attacker, defender, record, rollResult, intentLabel }) {
  const live = liveFacade();
  if (!live?.isEnabled?.()) return false;

  // Prompts go only to the defender owners and the GMs, never to the attacker.
  const prompt = live.audienceForActors?.([defender]) ?? [];
  const support = ephemeralSocialSupport(record, { hasTarget: !!defender, defenderResponders: prompt.length });
  if (!support.supported) {
    console.info("exalted2e | social attack uses the chat card:", support.reasons.join(", "));
    return false;
  }
  const selfId = game.user.id;
  const deps = {
    live, t: liveFormat, selfId, showDice,
    audiences: { prompt, all: [...new Set([...prompt, ...liveAudience([attacker])])], gms: live.audienceGMs?.() ?? [] },
    names: { attacker: attacker.name, defender: defender.name },
    canRefuse: rec => (game.actors.get(rec.defenderId)?.system?.willpower?.max ?? 0) > 0,
    canAffordResist: rec => (game.actors.get(rec.defenderId)?.system?.willpower?.value ?? 0) >= (rec.wpToResist ?? 0),
  };
  const rolled = {
    attackerName: attacker.name, defenderName: defender.name, intentLabel,
    rollSuccesses: record.rollSuccesses, preStep2EffectiveMDV: record.preStep2EffectiveMDV,
    targetMotivation: record.isMotivationBreak ? record.targetMotivation : "",
  };
  // Detached: rollSocialAttack returns at once, as it does when it posts the card.
  runSocialFlow(deps, { record, diceRoll: rollResult?.foundryRoll ?? null, rolled }).catch(err =>
    console.error("exalted2e | ephemeral social flow crashed", err));
  return true;
}
