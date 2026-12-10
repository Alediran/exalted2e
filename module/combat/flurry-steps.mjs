// module/combat/flurry-steps.mjs
// The work of one Flurry attack button, without any ChatMessage. Both the chat-card handler
// (.btn-flurry-attack in module/hooks/chat-cards.mjs) and the ephemeral step
// (module/live/button-card-handlers.mjs) call this. The dice penalty is applied by rollAttack
// through the combatant's flurry flag, so nothing extra is needed here.

/**
 * Start the normal attack roll flow for one declared flurry attack. The caller must own the actor.
 * @returns {Promise<object|null>} what rollAttack returns (a card message or a flow handle), or null when
 *   the attack was not made (the dialog was closed, no target, ...)
 */
export async function fireFlurryAttack(actor, weaponId, modeIndex = 0) {
  const { ExaltedRoll } = await import("../rolls/exalted-roll.mjs");
  return ExaltedRoll.rollAttack(actor, weaponId, { modeIndex });
}
