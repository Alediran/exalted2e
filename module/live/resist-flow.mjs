// module/live/resist-flow.mjs
// The ephemeral resist chain: one prompt to the resisting actor's owners and the GMs, one step run by
// whoever answers, an optional result toast. Runs on the client that detected the hazard or applied
// the status, which owns the flow. Pure orchestration: every Foundry call comes in through `deps`.

import {
  RESIST_STEP, statusResistPromptFields, hazardResistPromptFields, statusResistResultFields, resistNoticeFields,
} from "./builders.mjs";

// A roll that was not made (the roll dialog was closed) asks again. After this many tries the prompt is dropped.
export const RESIST_RETRY_CAP = 3;

const KINDS = {
  status: {
    family: "status", step: RESIST_STEP.STATUS, prompt: statusResistPromptFields,
    name: d => d.targetName,
    result: (v, d, ctx) => statusResistResultFields({ ...v, targetName: d.targetName, status: d.status }, ctx),
  },
  hazard: {
    family: "system", step: RESIST_STEP.HAZARD, prompt: hazardResistPromptFields,
    name: d => d.actorName,
    result: null,   // the step handler already posted the resisted or damage notice
  },
};

/**
 * @param {object} deps  { live, t, selfId, audiences:{ prompt, all } }  prompt = who may answer, all = who sees the toasts
 * @param {{ kind: "status"|"hazard", data: object }} input  `data` is the card data
 */
export async function runResistFlow(deps, { kind, data }) {
  const { live, t, audiences } = deps;
  const cfg = KINDS[kind];
  const flow = live.flows.create({ ownerUserId: deps.selfId, family: cfg.family });
  const flowId = flow.id;
  const toast = (key, d) => live.emit(resistNoticeFields(key, d, { flowId, audience: audiences.all, t, family: cfg.family }));

  try {
    for (let misses = 0; misses < RESIST_RETRY_CAP; misses++) {
      const answer = await live.ask(cfg.prompt(data, { flowId, audience: audiences.prompt, t }));
      if (answer.cancelled) { await toast("EX2E.LiveResistCancelled"); return; }

      const res = await live.awaitResult(flowId, cfg.step);
      live.clearClaim?.(flowId);
      if (res.cancelled) { await toast("EX2E.LiveResistCancelled"); return; }
      if (res.timedOut)  { await toast("EX2E.LiveResistTimedOut");  return; }
      if (res.error)     { await toast("EX2E.LiveStepFailed", { error: res.error }); return; }

      const v = res.value ?? null;
      if (v?.skipped) { await toast("EX2E.LiveResistSkipped", { target: cfg.name(data) }); return; }
      if (v?.missing) { await toast("EX2E.LiveResistMissing"); return; }
      if (v?.done) {
        if (cfg.result) await live.emit(cfg.result(v, data, { flowId, audience: audiences.all, t }));
        return;
      }
    }
    await toast("EX2E.LiveResistRetryCap");
  } catch (err) {
    console.error("exalted2e | ephemeral resist flow failed", err);
    try { await toast("EX2E.LiveStepFailed", { error: String(err?.message ?? err) }); } catch { /* ignore */ }
  } finally {
    live.flows.end(flowId);
  }
}
