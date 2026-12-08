// module/live/attack-step-handlers.mjs
// Foundry-only handlers for the ephemeral attack steps. Each runs on the client of whoever
// answered the prompt (an owner of the actor, or the GM), so the writes are allowed.
// Every handler returns a JSON-safe value for the flow owner, or null.

import { runDefenseStep, rollDamageStep, applyDamageStep, tryFireAttackSuccess, applyOnHitSoakReduction } from "../combat/attack-steps.mjs";
import { computeKnockbackResolution, resolveKnockdownResist } from "../combat/knockback.mjs";

/** Dodge or Parry opens the Step-2 dialog. "hit" is a manual defense with DV 0. */
export async function defendHandler({ event, choice }) {
  const { attack, targetId } = event.payload.stepInput;
  const targetActor = game.actors.get(targetId);
  if (!targetActor) return null;
  if (choice === "dodge" || choice === "parry") {
    return runDefenseStep({ attack, defenseType: choice, targetActor });
  }
  const newAttack = { ...attack, defense: { type: "manual", dv: 0 } };
  tryFireAttackSuccess(newAttack);
  await applyOnHitSoakReduction(newAttack, targetActor);
  return newAttack;
}

/** Roll damage. The apply setting only affects the card button, so pass false. */
export async function damageHandler({ event }) {
  const { attack, targetId, inputs } = event.payload.stepInput;
  const targetActor = targetId ? game.actors.get(targetId) : null;
  return rollDamageStep({ attack, targetActor, inputs, autoApply: false });
}

/** Apply damage to the target, then work out knockback, stun and knockdown. */
export async function applyHandler({ event }) {
  const { attack, targetId, rawDamage, damageType, effectivePool } = event.payload.stepInput;
  const targetActor = game.actors.get(targetId);
  if (!targetActor) return null;
  const healthBefore = foundry.utils.deepClone(targetActor._source.system.health);
  await applyDamageStep({ attack, targetActor, rawDamage, damageType, effectivePool });
  let knockback = null;
  try {
    knockback = await computeKnockbackResolution(attack, { effectivePool, rawDamage });
  } catch (err) {
    console.error("exalted2e | knockback failed", err);
  }
  return { rawDamage, damageType, targetName: targetActor.name, targetId, healthBefore, knockback };
}

/** Roll the knockdown resist for the target. */
export async function knockdownHandler({ event }) {
  const targetActor = game.actors.get(event.payload.stepInput.targetId);
  if (!targetActor) return null;
  return { passed: await resolveKnockdownResist(targetActor) };
}
