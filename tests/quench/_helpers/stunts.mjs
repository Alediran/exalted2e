/**
 * Pending stunt records for a combatant: the "Pending stunt reward" effects on its
 * actor (flags.exalted2e.stuntReward), plus any record left on the old combatant
 * flag. Returns an array (possibly empty), never undefined. Use for assertions
 * only; banking goes through production bankStuntReward.
 */
export function getPendingStunts(combatant) {
  if (!combatant) return [];
  const fromEffects = (combatant.actor?.effects ?? [])
    .filter(e => e.flags?.exalted2e?.stuntReward)
    .map(e => e.flags.exalted2e.stuntReward);
  const legacy = combatant.getFlag("exalted2e", "pendingStuntRewards") ?? [];
  return [...fromEffects, ...legacy];
}

/**
 * Locate the most recent ChatMessage carrying a stunt-reward card.
 * Match is by rendered HTML containing `ex2e-stunt-reward-card`.
 *
 * @param {ChatMessages} [messages=game.messages] — defaults to the world's
 *   ChatMessages collection.
 * @returns {ChatMessage|null}
 */
export function findStuntRewardCard(messages = game.messages) {
  const all = Array.from(messages?.contents ?? messages ?? []);
  for (let i = all.length - 1; i >= 0; i--) {
    const msg = all[i];
    if (typeof msg.content === "string" && msg.content.includes("ex2e-stunt-reward-card")) {
      return msg;
    }
  }
  return null;
}
