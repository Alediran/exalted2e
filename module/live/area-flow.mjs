// module/live/area-flow.mjs
// The ephemeral area attack: an attack toast with the damage dice, one resist prompt per target (all asked
// at once, each to that target's owners and the GMs), one result toast, one apply prompt per target that
// needs it, a damage toast with Undo per applied target, then a GM-only prompt to remove the template.
// Runs on the attacker client, which owns the flow. Pure orchestration: every Foundry call comes in through `deps`.
//
// Parallel prompts: the result tracker keys results by flowId + step only, so two targets asking the same
// step on one flow would collide. Each target therefore gets its own sub-flow (`<flowId>:<targetId>`), created
// through live.flows.create like any flow. The step keys and handlers stay the same; no engine change.

import { areaFinalDamage } from "../combat/area-steps.mjs";
import {
  AREA_STEP, areaAttackFields, areaResistPromptFields, areaResultFields, areaApplyPromptFields,
  areaDamageFields, areaTemplatePromptFields, areaNoticeFields,
} from "./area-builders.mjs";

// A step that returns null is asked again. After this many tries that target is given up on.
export const AREA_RETRY_CAP = 3;

/**
 * @param {object} deps  { live, t, selfId, showDice?, typeLabel(damageTypeId), audiences: { all, gms, targets: { [actorId]: userIds } } }
 * @param {{ attack: object, diceRoll?: object }} input  `attack` is the area attack snapshot (isAreaAttack, regionId, areaShape,
 *   areaTargets, areaResist, rawDamage, damageType, weaponName, actorName)
 */
export async function runAreaFlow(deps, { attack, diceRoll = null }) {
  const { live, t, audiences } = deps;
  const flow = live.flows.create({ ownerUserId: deps.selfId, family: "attack" });
  const flowId = flow.id;
  const subIds = [];
  const base = audience => ({ flowId, audience, t });
  const toast = (key, data) => live.emit(areaNoticeFields(key, data, base(audiences.all)));

  // Own the set of targets, one entry per actor id.
  const seen = new Set();
  const targets = (attack.areaTargets ?? []).filter(tg => tg?.id && !seen.has(tg.id) && seen.add(tg.id));
  const effect = attack.areaResist?.effect ?? "avoid";
  const typeLabel = deps.typeLabel?.(attack.damageType) ?? attack.damageType;
  const subFlow = id => {
    const sid = `${flowId}:${id}`;
    live.flows.create({ ownerUserId: deps.selfId, family: "attack", id: sid });
    subIds.push(sid);
    return sid;
  };

  // Ask one step of one flow until it gives a value. Returns { value } or { status } with
  // status one of cancelled, timedOut, error, missing, retryCap (and `error` text).
  const askStep = async (id, buildFields, step) => {
    for (let tries = 0; tries < AREA_RETRY_CAP; tries++) {
      const answer = await live.ask(buildFields());
      if (answer.cancelled) return { status: "cancelled" };
      const res = await live.awaitResult(id, step);
      live.clearClaim?.(id);
      if (res.cancelled) return { status: "cancelled" };
      if (res.timedOut)  return { status: "timedOut" };
      if (res.error)     return { status: "error", error: res.error };
      const v = res.value ?? null;
      if (v?.missing)    return { status: "missing" };
      if (v) return { value: v };
      // null: nothing was rolled. Ask again.
    }
    return { status: "retryCap" };
  };

  // A step that failed for a target is reported once; the target counts as not resisted.
  const noticeFor = async (status, name, error) => {
    if (status === "error")    await toast("EX2E.LiveStepFailed", { error });
    else if (status === "missing")  await toast("EX2E.LiveAreaMissing", { target: name });
    else if (status === "retryCap") await toast("EX2E.LiveAreaRetryCap", { target: name });
  };

  try {
    if (diceRoll && deps.showDice) await deps.showDice(diceRoll, audiences.all);
    await live.emit(areaAttackFields({
      attackerName: attack.actorName, weaponName: attack.weaponName, rawDamage: attack.rawDamage,
      shape: attack.areaShape, targetCount: targets.length, typeLabel,
    }, base(audiences.all)));

    // ── Resist: every target at the same time, each on its own sub-flow ──
    const subOf = new Map(targets.map(tg => [tg.id, subFlow(tg.id)]));
    const results = await Promise.all(targets.map(async tg => {
      const audience = audiences.targets?.[tg.id] ?? [];
      const out = { id: tg.id, name: tg.name, passed: false, successes: 0, noAnswer: true };
      if (!audience.length) return out;
      const id = subOf.get(tg.id);
      const step = await askStep(id, () => areaResistPromptFields(
        { target: tg, attackerName: attack.actorName, weaponName: attack.weaponName, areaResist: attack.areaResist },
        { flowId: id, audience, t }), AREA_STEP.RESIST);
      if (step.status) { await noticeFor(step.status, tg.name, step.error); return out; }
      if (step.value.done) return { ...out, passed: !!step.value.passed, successes: step.value.successes ?? 0, noAnswer: false };
      return out; // skipped
    }));
    await live.emit(areaResultFields({ results }, base(audiences.all)));

    // ── Apply: every target that failed (every target when the effect reduces damage) ──
    const needsApply = results.map(r => ({
      r, damage: areaFinalDamage({ rawDamage: attack.rawDamage, effect, successes: r.successes }),
    })).filter(({ r, damage }) => damage > 0 && (effect === "reduce" || !r.passed));
    await Promise.all(needsApply.map(async ({ r, damage }) => {
      const audience = audiences.targets?.[r.id] ?? [];
      if (!audience.length) return;
      const id = subOf.get(r.id);
      const target = { id: r.id, name: r.name };
      const step = await askStep(id, () => areaApplyPromptFields(
        { target, damage, damageType: attack.damageType, typeLabel }, { flowId: id, audience, t }), AREA_STEP.APPLY);
      if (step.status) { await noticeFor(step.status, r.name, step.error); return; }
      const v = step.value;
      if (!v.done || v.none || !v.targetId) return;
      await live.emit(areaDamageFields(
        { targetId: v.targetId, targetName: v.targetName ?? r.name, damage, typeLabel, before: v.before },
        base(audiences.all)));
    }));

    // ── Template: the GMs may remove the Region ──
    if (attack.regionId) {
      if (!(audiences.gms ?? []).length) { await toast("EX2E.LiveAreaTemplateNoGM"); return; }
      const step = await askStep(flowId, () => areaTemplatePromptFields(
        { regionId: attack.regionId, attackerName: attack.actorName, weaponName: attack.weaponName },
        base(audiences.gms)), AREA_STEP.TEMPLATE);
      if (step.status === "cancelled")      await toast("EX2E.LiveAreaCancelled");
      else if (step.status === "timedOut")  await toast("EX2E.LiveStepTimedOut");
      else if (step.status === "error")     await toast("EX2E.LiveStepFailed", { error: step.error });
      else if (step.status === "missing")   await toast("EX2E.LiveAreaTemplateMissing");
    }
  } catch (err) {
    console.error("exalted2e | ephemeral area flow failed", err);
    try { await toast("EX2E.LiveStepFailed", { error: String(err?.message ?? err) }); } catch { /* ignore */ }
  } finally {
    for (const id of subIds) live.flows.end(id);
    live.flows.end(flowId);
  }
}
