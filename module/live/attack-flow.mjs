// module/live/attack-flow.mjs
// The ephemeral attack chain: attack toast, defender prompt, defense result, damage prompt,
// damage result, apply, knockback. Runs on the attacker's client, which owns the flow.
// Pure orchestration: every Foundry call comes in through `deps`.

import { computeAttackOutcome } from "../rolls/attack-math.mjs";
import {
  ATTACK_STEP, attackRolledFields, defensePromptFields, thirdExcAttackerPromptFields, thirdExcDefenderPromptFields, counterattackPromptFields, defenseResultFields, damagePromptFields,
  damageResultFields, applyPromptFields, postSoakPromptFields, appliedFields, knockbackFields, knockdownPromptFields, noticeFields, flowLockFields,
} from "./builders.mjs";

// Step 9 results that survive a Third Excellency rewind.
const STEP9_KEYS = ["counterattackTriggered", "counterattackCharm", "step9Passed"];

// A Third Excellency or Counterattack answer that changes nothing (payment failed, dialog closed) is
// asked again. After this many in a row the step counts as passed, so a broken charm cannot trap the flow.
export const RETRY_CAP = 3;
const sameAttack = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);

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
 * Step 4 gate, before any defense exists (computeAttackOutcome needs a defense, so it cannot be used here).
 * The attacker cannot know about a perfect defense yet; computeAttackOutcome ignores Step 4 for one later.
 */
export function attackerThirdEligible(attack) {
  return !!attack?.attackerHasThirdExc
    && (attack.firstExcDice ?? 0) === 0
    && (attack.secondExcSuccesses ?? 0) === 0
    && !attack.thirdExcUsedByAttacker
    && !attack.step4Passed;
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

  // Third Excellency undo. history keeps the attack as it was BEFORE each Third step (4 or 5).
  // An undo of an activation of this flow rewinds to that point, until the damage step starts.
  const history = [];
  let pendingRewind = null;
  let damageStarted = false;
  let current = null;
  // Locks the Third Excellency undo and tells every client. Runs once.
  const lockDamage = async () => {
    if (damageStarted) return;
    damageStarted = true;
    await live.emit(flowLockFields({ flowId, audience: audiences.all, t }));
  };
  const offUndo = live.onFlowUndo?.(flowId, ({ step }) => {
    if (damageStarted) return;
    const idx = history.findIndex(h => h.step === step);
    if (idx < 0) return;
    if (pendingRewind && pendingRewind.idx <= idx) return;
    pendingRewind = { idx };
    // Close only the open prompt. The flow keeps running and asks the same question again.
    live.cancelPrompt?.(flowId);
  });
  // Returns true when a rewind was waiting: the attack is back to the state before that Third step.
  const rewindIfPending = async () => {
    if (!pendingRewind) return false;
    const { idx } = pendingRewind;
    pendingRewind = null;
    // Step 9 is not repeated: a counterattack that fired cannot fire twice, a pass is not asked again.
    const carried = {};
    for (const k of STEP9_KEYS) if (current?.[k] !== undefined) carried[k] = current[k];
    current = Object.keys(carried).length ? { ...history[idx].before, ...carried } : history[idx].before;
    history.length = idx;
    live.flows.update(flowId, { attack: current });
    await notice("EX2E.LiveThirdExcUndone");
    return true;
  };

  try {
    await deps.showDice(diceRoll, audiences.all);
    await live.emit(attackRolledFields(attack, base(audiences.all)));

    // Order (RAW): Step 4 attacker Third Excellency, defense, Step 5 defender Third Excellency, damage.
    // The loop repeats when an undo rewinds the flow to an earlier point.
    //   Undo of Step 4 -> current is the attack before Step 4 (no defense yet): Step 4 is asked again.
    //   Undo of Step 5 -> current is the defended attack before Step 5: Step 5 is asked again.
    current = attack;
    let damageInput, dAnswer, outcome;
    for (;;) {
    // 1. Step 4. Asked before any defense exists, so the defender sees the rerolled successes.
    // A null answer asks again.
    let missed4 = 0;
    while (attackerThirdEligible(current)) {
      const before = current;
      const answer = await live.ask(thirdExcAttackerPromptFields(current,
        { ...base(audiences.attacker), stepInput: { attack: current, targetId: current.targetId } }));
      if (answer.cancelled) {
        if (await rewindIfPending()) break;
        await notice("EX2E.LiveAttackCancelled"); return;
      }
      const r = await stepResult(ATTACK_STEP.THIRD_ATTACKER);
      if (r.stop) return;
      if (r.value && !sameAttack(before, r.value)) {
        missed4 = 0;
        history.push({ step: 4, before });
        current = r.value;
        live.flows.update(flowId, { attack: current });
      } else if (++missed4 >= RETRY_CAP) {
        current = { ...current, step4Passed: true };
        live.flows.update(flowId, { attack: current });
        await notice("EX2E.LiveThirdRetryCap");
      }
      if (await rewindIfPending()) break;
    }
    if (await rewindIfPending()) continue;

    // 2. Defense. Ask again when the answerer backs out of the Step-2 dialog.
    let rewound = false;
    while (!current.defense) {
      const answer = await live.ask(defensePromptFields(current, base(audiences.defender)));
      if (answer.cancelled) {
        if (await rewindIfPending()) { rewound = true; break; }
        await notice("EX2E.LiveAttackCancelled"); return;
      }
      const r = await stepResult(ATTACK_STEP.DEFEND);
      if (r.stop) return;
      if (await rewindIfPending()) { rewound = true; break; }
      if (r.value) { current = r.value; live.flows.update(flowId, { attack: current }); }
      else await notice("EX2E.LiveDefenseCancelled");
    }
    if (rewound) continue;

    // 3. Step 5: the defender's Third Excellency. A null answer asks again.
    outcome = computeAttackOutcome(current);
    let missed5 = 0;
    while (outcome.showDefenderReroll) {
      const before = current;
      const answer = await live.ask(thirdExcDefenderPromptFields(current,
        { ...base(audiences.defender), stepInput: { attack: current, targetId: current.targetId } }));
      if (answer.cancelled) {
        if (await rewindIfPending()) { rewound = true; break; }
        await notice("EX2E.LiveAttackCancelled"); return;
      }
      const r = await stepResult(ATTACK_STEP.THIRD_DEFENDER);
      if (r.stop) return;
      if (r.value && !sameAttack(before, r.value)) {
        missed5 = 0;
        history.push({ step: 5, before });
        current = r.value;
        live.flows.update(flowId, { attack: current });
      } else if (++missed5 >= RETRY_CAP) {
        current = { ...current, step5Passed: true };
        live.flows.update(flowId, { attack: current });
        await notice("EX2E.LiveThirdRetryCap");
      }
      if (await rewindIfPending()) { rewound = true; break; }
      outcome = computeAttackOutcome(current);
    }
    if (rewound) continue;

    // 3b. Step 9: the defender's Counterattack. The counterattack is its own flow, so this cannot loop.
    // A null answer (dialog cancelled, charm not paid for) asks again.
    let missed9 = 0;
    while (outcome.showCounterattack) {
      const answer = await live.ask(counterattackPromptFields(current,
        { ...base(audiences.defender), stepInput: { attack: current, targetId: current.targetId } }));
      if (answer.cancelled) {
        if (await rewindIfPending()) { rewound = true; break; }
        await notice("EX2E.LiveAttackCancelled"); return;
      }
      const r = await stepResult(ATTACK_STEP.COUNTERATTACK);
      if (r.stop) return;
      if (r.value && !sameAttack(current, r.value)) {
        missed9 = 0;
        current = r.value;
        live.flows.update(flowId, { attack: current });
      } else if (++missed9 >= RETRY_CAP) {
        current = { ...current, step9Passed: true };
        live.flows.update(flowId, { attack: current });
        await notice("EX2E.LiveThirdRetryCap");
      }
      if (await rewindIfPending()) { rewound = true; break; }
      outcome = computeAttackOutcome(current);
    }
    if (rewound) continue;
    await live.emit(defenseResultFields(current, outcome, base(audiences.all)));
    if (await rewindIfPending()) continue;
    if (!outcome.showRollDamage) return;

    // 4. Damage roll. The attacker side answers.
    damageInput = damageInputFor(current, outcome);
    // 4a. The defender's per-mote post-soak spend. Motes cannot be handed back, so the flow locks first:
    // a Third Excellency undo can no longer rewind to a point before the spend.
    const offer = deps.postSoakOffer?.(damageInput) ?? null;
    if (offer) {
      await lockDamage();
      const answer = await live.ask(postSoakPromptFields(current, offer,
        { ...base(audiences.defender), stepInput: damageInput }));
      let spent = 0;
      if (!answer.cancelled) {
        const r = await stepResult(ATTACK_STEP.POST_SOAK);
        if (r.stop) return;
        spent = Math.max(0, Number(r.value?.spent) || 0);
      }
      damageInput = { ...damageInput, inputs: { ...damageInput.inputs, postSoakMotesSpent: spent } };
    }
    dAnswer = await live.ask(damagePromptFields(current, outcome, { ...base(audiences.attacker), stepInput: damageInput }));
    if (dAnswer.cancelled) {
      if (await rewindIfPending()) continue;
      await notice("EX2E.LiveAttackCancelled"); return;
    }
    if (await rewindIfPending()) continue;
    break;
    }
    // From here the damage depends on the Step 4 and 5 results: no more undo of those.
    await lockDamage();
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
    offUndo?.();
    live.flows.end(flowId);
  }
}
