// module/live/attack-support.mjs
// Pure. Decides whether one attack can run as an ephemeral flow. Anything that needs a step the
// flow does not port yet returns a reason, and the attack posts the normal chat card instead.

// Kill switch. On by default. Tests turn it off to check the card fallback.
let ready = true;
export const isAttackEphemeralReady = () => ready;
export const setAttackEphemeralReady = value => { ready = !!value; };

/**
 * @param {object} attack  the attack snapshot
 * @param {{ hasTarget: boolean, isClinch: boolean, targetHasThirdExc: boolean,
 *           targetHasCounterattack: boolean, defenderResponders: number }} ctx
 * @returns {{ supported: boolean, reasons: string[] }}
 */
export function ephemeralAttackSupport(attack, ctx) {
  if (!ready) return { supported: false, reasons: ["not-ready"] };
  const reasons = [];
  if (!ctx.hasTarget)               reasons.push("no-target");
  if (ctx.defenderResponders <= 0)  reasons.push("no-responder");
  if (ctx.isClinch)                 reasons.push("clinch");
  if (attack?.isCounterattack)      reasons.push("counterattack");
  if (attack?.isHomingReattack)     reasons.push("homing-reattack");
  if (attack?.homingAttack)         reasons.push("homing");
  if (attack?.attackerHasThirdExc)  reasons.push("attacker-third-excellency");
  if (ctx.targetHasThirdExc)        reasons.push("defender-third-excellency");
  if (ctx.targetHasCounterattack)   reasons.push("defender-counterattack");
  return { supported: reasons.length === 0, reasons };
}
