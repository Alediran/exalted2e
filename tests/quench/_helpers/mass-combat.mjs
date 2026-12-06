import { ExaltedRoll } from "../../../module/rolls/exalted-roll.mjs";

/**
 * Pin every ExaltedRoll#evaluate to a queued success count, in call order
 * (extra calls get 0). rollMassCombatAttack evaluates: attack, damage, endurance,
 * then (only when magnitude is lost) rout. Returns a restore function; call it
 * in a finally block.
 */
export function stubEvaluateSuccesses(queue) {
  const orig = ExaltedRoll.prototype.evaluate;
  ExaltedRoll.prototype.evaluate = async function () {
    this.successes = queue.length ? queue.shift() : 0;
    this.diceDetails = [];
    this.botch = false;
    return this;
  };
  return () => { ExaltedRoll.prototype.evaluate = orig; };
}

/** Chat messages created after `beforeIds` (a Set of ids) was snapshotted. */
export function newMessagesSince(beforeIds) {
  return game.messages.filter(m => !beforeIds.has(m.id));
}
