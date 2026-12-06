// tests/quench/_helpers/rolls.mjs
// Deterministic dice for rollAttack / rollPool / rollNpcAttack tests.
// Restores the original evaluate() through cleanupOnAfter, so sweep() undoes it.

import { cleanupOnAfter } from "./cleanup.mjs";
import { ExaltedRoll, ExaltedRollResult } from "../../../module/rolls/exalted-roll.mjs";

/**
 * Replace ExaltedRoll#evaluate so each call returns a REAL ExaltedRollResult whose
 * dice give exactly the next queued number of dice successes (face 8 per success;
 * a single face 2 for 0). Second Excellency successes and the external penalty of
 * the roll are still added by ExaltedRollResult itself. Calls beyond the queue use
 * `fallback`. Restoring is automatic (cleanupOnAfter); call the returned `restore`
 * earlier if the test needs real dice again.
 *
 * @param {number[]} queue    dice successes per evaluate() call, in call order
 * @param {{fallback?: number}} [opts]
 * @returns {{ calls: object[], restore: Function }} `calls` records each roll's
 *   totalPool / targetNumber / flavor at the time it was evaluated.
 */
export function stubRollSuccesses(queue = [], { fallback = 0 } = {}) {
  const orig = ExaltedRoll.prototype.evaluate;
  const pending = [...queue];
  const calls = [];
  let restored = false;
  const restore = () => {
    if (restored) return;
    restored = true;
    ExaltedRoll.prototype.evaluate = orig;
  };
  cleanupOnAfter(restore);
  ExaltedRoll.prototype.evaluate = async function () {
    const n = pending.length ? pending.shift() : fallback;
    calls.push({ pool: this.totalPool, targetNumber: this.targetNumber, flavor: this.flavor });
    const dice = n > 0 ? Array(n).fill(8) : [2];
    const foundryRoll = await new Roll("1d1").evaluate();
    return new ExaltedRollResult(dice, {
      pool:                this.totalPool,
      flavor:              this.flavor,
      actorName:           this.actorName,
      stunt:               this.stunt,
      moteCost:            this.moteCost,
      moteType:            this.moteType,
      foundryRoll,
      firstExcDice:        this.firstExcDice,
      secondExcSuccesses:  this.secondExcSuccesses,
      usedThirdExcellency: this.useThirdExcellency,
      specialty:           this.specialty,
      externalPenalty:     this.externalPenalty,
      targetNumber:        this.targetNumber,
      cardFamily:          this.cardFamily
    });
  };
  return { calls, restore };
}

/**
 * Replace game.user.targets with a Set of `{ actor }` stand-ins (plus the first()
 * helper the production code calls). Restores the original instance property
 * through cleanupOnAfter. Pass an empty array for "nothing targeted".
 * @param {Actor[]} actors
 */
export function stubUserTargets(actors = []) {
  const desc = Object.getOwnPropertyDescriptor(game.user, "targets");
  // Foundry code that walks game.user.targets calls Token methods (for example _drawTargetArrows) on every
  // entry, so each stand-in answers any unknown method with a no-op (but never looks like a thenable).
  const standIn = actor => new Proxy({ actor, document: { actor } }, {
    get: (t, k) => (k in t ? t[k] : (typeof k === "symbol" || k === "then" || k === "toJSON") ? undefined : () => {})
  });
  const fake = new Set(actors.map(standIn));
  // Foundry defines Set.prototype.first as read-only, so a plain assignment throws: define an own property.
  Object.defineProperty(fake, "first", { value() { return [...this][0] ?? undefined; }, configurable: true, writable: true });
  Object.defineProperty(game.user, "targets", { value: fake, configurable: true, writable: true });
  cleanupOnAfter(() => {
    if (desc) Object.defineProperty(game.user, "targets", desc);
    else delete game.user.targets;
  });
  return fake;
}
