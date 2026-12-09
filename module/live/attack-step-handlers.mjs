// module/live/attack-step-handlers.mjs
// Foundry-only handlers for the ephemeral attack steps. Each runs on the client of whoever
// answered the prompt (an owner of the actor, or the GM), so the writes are allowed.
// Every handler returns a JSON-safe value for the flow owner, or null.

import { runDefenseStep, rollDamageStep, applyDamageStep, tryFireAttackSuccess, applyOnHitSoakReduction, postSoakOfferFor, askAndSpendPostSoakMotes } from "../combat/attack-steps.mjs";
import { computeKnockbackResolution, resolveKnockdownResist } from "../combat/knockback.mjs";
import { findThirdExcCharm, rerollAttackFailures, bumpDefenderDV } from "../combat/third-excellency.mjs";
import { showDice } from "./gate.mjs";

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

/**
 * Step 4: the attacker's Third Excellency reroll, or pass. When the charm cannot be paid for,
 * the attack comes back unchanged and the flow asks again.
 */
export async function thirdAttackerHandler({ event, choice }) {
  const { attack } = event.payload.stepInput;
  if (choice !== "reroll") {
    // Step 4 runs before the defense, so there is no defense to resolve yet. The defense step fires the hook.
    const passed = { ...attack, step4Passed: true };
    if (passed.defense) tryFireAttackSuccess(passed);
    return passed;
  }
  const attacker = game.actors.get(attack.actorId);
  const charm = findThirdExcCharm(attacker, attack.attackerExcKey);
  if (!charm) return attack;
  if (!(await charm.activateCharm({ flow: { flowId: event.flowId, step: 4, ownerId: event.ownerId } }))) return attack;
  const { newAttack, roll } = await rerollAttackFailures(attack);
  if (roll) await showDice(roll, null);
  if (newAttack.defense) tryFireAttackSuccess(newAttack);
  return newAttack;
}

/** Step 5: the defender's Third Excellency DV bump, or pass. Same rules as Step 4. */
export async function thirdDefenderHandler({ event, choice }) {
  const { attack } = event.payload.stepInput;
  if (choice !== "bump") {
    const passed = { ...attack, step5Passed: true };
    tryFireAttackSuccess(passed);
    return passed;
  }
  const defender = game.actors.get(attack.targetId);
  const charm = findThirdExcCharm(defender, attack.defenderExcKey);
  if (!charm) return attack;
  if (!(await charm.activateCharm({ flow: { flowId: event.flowId, step: 5, ownerId: event.ownerId } }))) return attack;
  const newAttack = bumpDefenderDV(attack, defender);
  tryFireAttackSuccess(newAttack);
  return newAttack;
}

/**
 * Step 9: the defender's Counterattack, or pass. Runs on the defender's client. The counterattack is a
 * normal ephemeral attack with its own flow. The charm is activated WITHOUT a flow: undoing it refunds
 * the cost but neither rewinds this flow nor cancels the fired counterattack.
 * Cancelled dialog, failed payment or a missing actor give the attack back unchanged: the flow asks again.
 */
export async function counterattackHandler({ event, choice }) {
  const { attack } = event.payload.stepInput;
  if (choice !== "counter") return { ...attack, step9Passed: true };
  const defender = game.actors.get(attack.targetId);
  const originalAttacker = game.actors.get(attack.actorId);
  if (!defender || !originalAttacker) return attack;

  const charms = defender.items.filter(i => i.type === "charm" && (i.system.keywords ?? []).includes("Counterattack"));
  const weaponModes = defender.items.filter(i => i.type === "weapon" && i.system.equipped).flatMap(w =>
    (w.system.modes ?? []).map((mode, idx) => ({
      weaponId: w.id, modeIndex: idx,
      label: w.system.modes.length > 1 ? `${w.name} — ${mode.name}` : w.name,
    })));

  const { CounterattackDialog } = await import("../dialogs/counterattack-dialog.mjs");
  const picked = await CounterattackDialog.prompt({ charms, weaponModes, targetName: originalAttacker.name });
  if (!picked) return attack;
  const charm = defender.items.get(picked.charmId);
  if (!charm) return attack;
  if (!(await charm.activateCharm())) return attack;

  const { ExaltedRoll } = await import("../rolls/exalted-roll.mjs");
  await ExaltedRoll.rollAttack(defender, picked.weaponId, {
    modeIndex: picked.modeIndex,
    isCounterattack: true,
    originalAttackMessageId: null,   // no card in ephemeral mode; nothing reads it back
    explicitTargetActor: originalAttacker,
    extraKeywords: charm.system?.counterattackUnblockableVariant ? ["Unblockable"] : [],
  });
  return { ...attack, counterattackTriggered: true, counterattackCharm: charm.name };
}

/**
 * The defender's per-mote post-soak spend. Runs on the defender's client, so the dialog and the mote
 * spend are made by the owner. Returns the motes spent; a closed dialog or a gone offer is 0.
 */
export async function postSoakHandler({ event, choice }) {
  if (choice !== "spend") return { spent: 0 };
  const { attack, targetId, inputs } = event.payload.stepInput;
  const targetActor = targetId ? game.actors.get(targetId) : null;
  if (!targetActor) return { spent: 0 };
  const offer = postSoakOfferFor({ attack, targetActor, inputs });
  if (!offer) return { spent: 0 };
  return { spent: await askAndSpendPostSoakMotes(targetActor, offer) };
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
