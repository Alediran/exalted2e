// module/live/social-flow.mjs
// The ephemeral social attack chain: defender Step 2 prompt, then (on a hit that is not auto-resolved)
// the Resist or Accept prompt, then one result toast with Undo. Runs on the attacker client, which owns
// the flow. Pure orchestration: every Foundry call comes in through `deps`.

import {
  SOCIAL_STEP, socialAttackRolledFields, socialDefendPromptFields, socialResolvePromptFields, socialResultFields, socialNoticeFields, socialDisbelievePromptFields,
} from "./builders.mjs";

// A step that returns null (dialog closed, payment failed) is asked again. After this many tries the flow stops.
export const SOCIAL_RETRY_CAP = 3;

/** Copy the Step 2 outcome onto the record, the same fields `buildStep2FlagUpdates` writes to the card. */
export function applyStep2ToRecord(record, step2) {
  return {
    ...record,
    reversed: false,
    step2Resolved: true,
    step2Result: step2.dialogResult,
    defenderCharmIds: step2.activatedCharmIds,
    defenderMoteSpend: step2.defenderMoteSpend,
    effectiveMDV: step2.resolved.effectiveMDV,
    hit: step2.resolved.hit,
    wpToResist: step2.resolved.wpToResist,
    perfectDefense: step2.resolved.perfectDefense,
    motesResistApplied: step2.resolved.motesResistApplied,
    resolution: step2.resolution ?? record.resolution ?? null,
  };
}

/**
 * @param {object} deps  { live, t, selfId, showDice?, audiences:{ prompt, all, gms? }, names:{ attacker, defender }, canAffordResist(record), canRefuse?(record) }
 * @param {{ record: object, diceRoll?: object, rolled?: object }} input  `record` is the social attack ledger;
 *   `rolled` is the data for the first toast (see socialAttackRolledFields). Both optional parts are skipped when absent.
 */
export async function runSocialFlow(deps, { record, diceRoll = null, rolled = null }) {
  const { live, t, audiences, names } = deps;
  const flow = live.flows.create({ ownerUserId: deps.selfId, family: "attack" });
  const flowId = flow.id;
  const base = audience => ({ flowId, audience, t });
  const toast = (key, data) => live.emit(socialNoticeFields(key, data, base(audiences.all)));
  const attackerName = names.attacker, defenderName = names.defender;

  // Ask one step until it gives a value. Returns { value }, or { stop: true } after a notice.
  const askStep = async (promptFields, step) => {
    for (let tries = 0; tries < SOCIAL_RETRY_CAP; tries++) {
      const answer = await live.ask(promptFields);
      if (answer.cancelled) { await toast("EX2E.LiveSocialCancelled"); return { stop: true }; }
      const res = await live.awaitResult(flowId, step);
      live.clearClaim?.(flowId);
      if (res.cancelled) { await toast("EX2E.LiveSocialCancelled"); return { stop: true }; }
      if (res.timedOut)  { await toast("EX2E.LiveStepTimedOut");    return { stop: true }; }
      if (res.error)     { await toast("EX2E.LiveStepFailed", { error: res.error }); return { stop: true }; }
      const v = res.value ?? null;
      if (v?.missing)    { await toast("EX2E.LiveSocialMissing"); return { stop: true }; }
      if (v) return { value: v };
      // null: the dialog was closed or the payment failed. Ask again.
    }
    await toast("EX2E.LiveSocialRetryCap");
    return { stop: true };
  };

  try {
    if (diceRoll && deps.showDice) await deps.showDice(diceRoll, audiences.all);
    if (rolled) await live.emit(socialAttackRolledFields(rolled, base(audiences.all)));

    let rec = record;
    const defend = await askStep(
      socialDefendPromptFields({ record: rec, attackerName, defenderName }, base(audiences.prompt)), SOCIAL_STEP.DEFEND);
    if (defend.stop) return;
    rec = applyStep2ToRecord(rec, defend.value);

    if (rec.hit && !rec.resolution) {
      const resolve = await askStep(
        socialResolvePromptFields({
          record: rec, attackerName, defenderName, canAfford: deps.canAffordResist(rec), canRefuse: deps.canRefuse?.(rec) ?? true,
        }, base(audiences.prompt)),
        SOCIAL_STEP.RESOLVE);
      if (resolve.stop) return;
      // Motivation Break answers add the fields the undo needs (permanent Willpower delta, broken motivation).
      const v = resolve.value;
      rec = { ...rec, resolution: v.resolution, appliedInfluenceEffectIds: v.appliedInfluenceEffectIds ?? rec.appliedInfluenceEffectIds };
      for (const k of ["defenderPermWpDelta", "brokenInThisAttack", "brokenFromMotivation"]) if (v[k] !== undefined) rec[k] = v[k];
    }
    await live.emit(socialResultFields({ record: rec, defenderName }, base(audiences.all)));

    // Illusion: the GM may roll Disbelieve for the marker the Accept just stamped. One question per attack.
    if ((rec.attackerCharmKeywords ?? []).includes("Illusion") && (rec.appliedInfluenceEffectIds ?? []).length) {
      if (!(audiences.gms ?? []).length) { await toast("EX2E.LiveSocialIllusionNoGM"); return; }
      const answer = await live.ask(socialDisbelievePromptFields({ record: rec, attackerName, defenderName }, base(audiences.gms)));
      if (answer.cancelled) { await toast("EX2E.LiveSocialCancelled"); return; }
      const res = await live.awaitResult(flowId, SOCIAL_STEP.DISBELIEVE);
      live.clearClaim?.(flowId);
      if (res.cancelled) await toast("EX2E.LiveSocialCancelled");
      else if (res.timedOut) await toast("EX2E.LiveStepTimedOut");
      else if (res.error) await toast("EX2E.LiveStepFailed", { error: res.error });
    }
  } catch (err) {
    console.error("exalted2e | ephemeral social flow failed", err);
    try { await toast("EX2E.LiveStepFailed", { error: String(err?.message ?? err) }); } catch { /* ignore */ }
  } finally {
    live.flows.end(flowId);
  }
}
