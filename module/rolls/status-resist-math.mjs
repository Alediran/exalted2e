// module/rolls/status-resist-math.mjs
// Pure helpers for the status-resist card (hooks/chat-cards.mjs,
// _postStatusResistCard and the ".btn-roll-resist" listener). No Foundry globals.

/** Turn an evaluated resist formula into a whole dice count of 0 or more. */
export function resistPoolDice(value) {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Decide the result of a status-resist roll.
 * A pool of 0 or less fails on its own (no roll). One success resists.
 * negatesCrippling (an active charm that negates Crippling effects) stops
 * the status from being applied, but the roll still counts as failed.
 * @param {{ pool: number, successes?: number, negatesCrippling?: boolean }} args
 * @returns {{ autoFail: boolean, resisted: boolean, applyStatus: boolean }}
 */
export function statusResistOutcome({ pool, successes = 0, negatesCrippling = false }) {
  const autoFail = resistPoolDice(pool) === 0;
  const resisted = !autoFail && (Number(successes) || 0) > 0;
  return { autoFail, resisted, applyStatus: !resisted && !negatesCrippling };
}

/** Card state key for one actor's resist roll on a card (see helpers/card-state.mjs). */
export function resistStateKey(actorId) {
  return `resisted.${actorId}`;
}

/**
 * Pick the dice for a resist roll: the count stored on the card when it is a
 * finite number (even 0), else the evaluated formula (old cards).
 * @param {*} storedDice
 * @param {() => number} evaluate
 */
export function pickResistPool(storedDice, evaluate) {
  return Number.isFinite(storedDice) ? resistPoolDice(storedDice) : resistPoolDice(evaluate());
}
