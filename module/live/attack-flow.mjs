// module/live/attack-flow.mjs
// The ephemeral attack chain: attack toast, defender prompt, defense result, damage prompt,
// damage result, apply, knockback. Runs on the attacker's client, which owns the flow.
// Pure orchestration: every Foundry call comes in through `deps`.

import { computeAttackOutcome } from "../rolls/attack-math.mjs";
import {
  ATTACK_STEP, attackRolledFields, defensePromptFields, defenseResultFields, damagePromptFields,
  damageResultFields, applyPromptFields, appliedFields, knockbackFields, knockdownPromptFields, noticeFields,
} from "./builders.mjs";

/** The inputs rollDamageStep needs, read from the snapshot and the outcome (same as the card's data-*). */
export function damageInputFor(attack, outcome) {
  return {
    attack,
    targetId: attack.targetId ?? null,
    inputs: {
      damagePool:               outcome.rawDamagePool,
      damageType:               attack.damageType || "lethal",
      overwhelming:             parseInt(attack.overwhelming) || 0,
      postSoakDice:             parseInt(attack.postSoakDamageDice) || 0,
      minimumDamage:            parseInt(attack.minimumDamage) || 0,
      rawDamageBonus:           parseInt(attack.rawDamageBonus) || 0,
      postSoakDamageMultiplier: parseFloat(attack.postSoakDamageMultiplier) || 1,
      damageSuccessMultiplier:  parseInt(attack.damageSuccessMultiplier) || 1,
      ignoreSoak:               attack.ignoreSoak === true,
      spiritAggravatedDamage:   attack.spiritAggravatedDamage === true,
      soak:                     outcome.effectiveTargetSoak ?? 0,
      targetId:                 attack.targetId ?? null,
    },
  };
}

/**
 * @param {object} deps  { live, t, selfId, showDice, audiences:{all,attacker,defender}, autoApply(), canWrite(targetId) }
 * @param {{ attack: object, diceRoll: object|null }} input
 */
export async function runAttackFlow(deps, { attack, diceRoll }) {
  const { live, t, audiences } = deps;
  const flow = live.flows.create({ ownerUserId: deps.selfId, family: "attack" });
  const flowId = flow.id;
  const base = audience => ({ flowId, audience, t });
  const notice = (key, data) => live.emit(noticeFields(key, data, base(audiences.all)));

  // Wait for a step result. Returns the value, or null after it has shown a notice and ended the flow.
  const stepResult = async step => {
    const res = await live.awaitResult(flowId, step);
    live.clearClaim?.(flowId);
    if (res.cancelled) { await notice("EX2E.LiveAttackCancelled"); return { stop: true }; }
    if (res.timedOut)  { await notice("EX2E.LiveStepTimedOut");    return { stop: true }; }
    if (res.error)     { await notice("EX2E.LiveStepFailed", { error: res.error }); return { stop: true }; }
    return { value: res.value ?? null };
  };

  try {
    await deps.showDice(diceRoll, audiences.all);
    await live.emit(attackRolledFields(attack, base(audiences.all)));

    // 1. Defense. Ask again when the answerer backs out of the Step-2 dialog.
    let current = null;
    while (!current) {
      const answer = await live.ask(defensePromptFields(attack, base(audiences.defender)));
      if (answer.cancelled) { await notice("EX2E.LiveAttackCancelled"); return; }
      const r = await stepResult(ATTACK_STEP.DEFEND);
      if (r.stop) return;
      current = r.value;
      if (!current) await notice("EX2E.LiveDefenseCancelled");
    }
    live.flows.update(flowId, { attack: current });
    const outcome = computeAttackOutcome(current);
    await live.emit(defenseResultFields(current, outcome, base(audiences.all)));
    if (!outcome.showRollDamage) return;

    // 2. Damage roll. The attacker side answers.
    const damageInput = damageInputFor(current, outcome);
    const dAnswer = await live.ask(damagePromptFields(current, outcome, { ...base(audiences.attacker), stepInput: damageInput }));
    if (dAnswer.cancelled) { await notice("EX2E.LiveAttackCancelled"); return; }
    const dRes = await stepResult(ATTACK_STEP.DAMAGE);
    if (dRes.stop) return;
    const dmg = dRes.value;
    if (!dmg) { await notice("EX2E.LiveDamageNone"); return; }
    await live.emit(damageResultFields(current, dmg, base(audiences.all)));
    if (dmg.rawDamage <= 0) return;

    // 3. Apply. Locally when this client may write to the target, else the defender side applies.
    const withDamage = { ...current, damageResult: dmg.damageResult };
    const applyInput = {
      attack: withDamage, targetId: current.targetId, rawDamage: dmg.rawDamage,
      damageType: dmg.effectiveDamageType, effectivePool: dmg.effectivePool,
    };
    let applied;
    if (deps.autoApply() && deps.canWrite(current.targetId)) {
      applied = await live.runStepLocal(ATTACK_STEP.APPLY, applyInput);
    } else {
      const aAnswer = await live.ask(applyPromptFields(current, dmg.damageResult, { ...base(audiences.defender), stepInput: applyInput }));
      if (aAnswer.cancelled) { await notice("EX2E.LiveAttackCancelled"); return; }
      const aRes = await stepResult(ATTACK_STEP.APPLY);
      if (aRes.stop) return;
      applied = aRes.value;
    }
    if (!applied) return;
    await live.emit(appliedFields(applied, dmg.damageResult.damageTypeLabel, base(audiences.all)));

    // 4. Knockback, stun, knockdown.
    const kb = knockbackFields(applied.knockback, applied.targetName, base(audiences.all));
    if (kb) await live.emit(kb);
    if (applied.knockback?.knockdownPending) {
      const kAnswer = await live.ask(knockdownPromptFields(applied.targetName,
        { ...base(audiences.defender), stepInput: { targetId: current.targetId } }));
      if (!kAnswer.cancelled) {
        const kRes = await stepResult(ATTACK_STEP.KNOCKDOWN);
        if (!kRes.stop && kRes.value) {
          await notice(kRes.value.passed ? "EX2E.LiveKnockdownPassed" : "EX2E.LiveKnockdownFailed", { target: applied.targetName });
        }
      }
    }

    // 5. Attacker movement (M58): a reminder only.
    if (current.attackerMovement?.enabled) await notice("EX2E.LiveAttackerMovement", { actor: current.actorName });
  } catch (err) {
    console.error("exalted2e | ephemeral attack flow failed", err);
    try { await notice("EX2E.LiveStepFailed", { error: String(err?.message ?? err) }); } catch { /* ignore */ }
  } finally {
    live.flows.end(flowId);
  }
}
