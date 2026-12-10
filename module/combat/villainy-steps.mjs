// module/combat/villainy-steps.mjs
// The work of the Act of Villainy Roll button, without any ChatMessage.
// The chat-card handler (module/hooks/chat-cards.mjs) uses rollVillainyPool and applyVillainySuccesses
// (through _resolveActOfVillainy); the ephemeral step (module/live/limit-step-handlers.mjs) uses
// performVillainyRoll, which is both together. The actor is written to by its owner or a GM.

/**
 * Roll the virtue pool and show the roll. Does not touch Limit.
 * @param {{ actor: Actor, pool: number, stunt?: number, actorName?: string }} p
 * @returns {Promise<number>} the successes
 */
export async function rollVillainyPool({ actor, pool, stunt = 0, actorName }) {
  const { ExaltedRoll } = await import("../rolls/exalted-roll.mjs");
  const roll   = new ExaltedRoll({
    pool,
    stunt,
    actorName: actorName ?? actor.name,
    flavor:    game.i18n.localize("EX2E.SplatActOfVillainy"),
  });
  const result = await roll.evaluate();
  await result.present({ actor, speaker: ChatMessage.getSpeaker({ actor }) });
  return result.successes ?? 0;
}

/**
 * Lower Limit by the successes (never below 0).
 * @returns {Promise<{ limitBefore: number, limitAfter: number }>}
 */
export async function applyVillainySuccesses(actor, successes) {
  const limitBefore = actor.system.limit ?? 0;
  const limitAfter  = Math.max(0, limitBefore - successes);
  await actor.update({ "system.limit": limitAfter });
  return { limitBefore, limitAfter };
}

/** Roll and apply in one go. Used by the ephemeral step, where the answering client owns the actor. */
export async function performVillainyRoll({ actor, pool, stunt = 0, actorName }) {
  const successes = await rollVillainyPool({ actor, pool, stunt, actorName });
  const { limitBefore, limitAfter } = await applyVillainySuccesses(actor, successes);
  return { successes, limitBefore, limitAfter };
}
