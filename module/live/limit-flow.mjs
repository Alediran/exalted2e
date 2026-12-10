// module/live/limit-flow.mjs
// The ephemeral Limit Break and Act of Villainy chains: one prompt to the actor's owners and the GMs, one step
// run by whoever answers, a result toast. Runs on the client that started it (the flow owner).
// Pure orchestration: every Foundry call comes in through `deps`.
//
// If the prompt can never be answered (cancelled, timed out, actor not found), the flow posts the old chat
// card through `deps.fallback`, so a Limit Break or an Act of Villainy is never lost.

import {
  LIMIT_STEP, limitBreakPromptFields, limitBreakResultFields,
  villainyPromptFields, villainyResultFields, limitNoticeFields,
} from "./builders.mjs";

const KINDS = {
  break: {
    step: LIMIT_STEP.BREAK, prompt: limitBreakPromptFields,
    result: (v, d, ctx) => limitBreakResultFields({ ...v, actorName: d.actorName }, ctx),
  },
  villainy: {
    step: LIMIT_STEP.VILLAINY, prompt: villainyPromptFields,
    result: (v, d, ctx) => villainyResultFields({ ...v, actorName: d.actorName }, ctx),
  },
};

/**
 * @param {object} deps  { live, t, selfId, audiences:{ prompt, all }, fallback? }
 * @param {{ kind: "break"|"villainy", data: object }} input
 */
export async function runLimitFlow(deps, { kind, data }) {
  const { live, t, audiences } = deps;
  const cfg = KINDS[kind];
  const flow = live.flows.create({ ownerUserId: deps.selfId, family: "status" });
  const flowId = flow.id;
  const toast = (key, d) => live.emit(limitNoticeFields(key, d, { flowId, audience: audiences.all, t }));
  // Nobody could take the prompt: say so and put the card in chat.
  const giveUp = async key => {
    await toast(key);
    if (deps.fallback) {
      try { await deps.fallback(); } catch (err) { console.error("exalted2e | limit fallback card failed", err); }
    }
  };

  try {
    const answer = await live.ask(cfg.prompt(data, { flowId, audience: audiences.prompt, t }));
    if (answer.cancelled) { await giveUp("EX2E.LiveLimitCancelled"); return; }

    const res = await live.awaitResult(flowId, cfg.step);
    live.clearClaim?.(flowId);
    if (res.cancelled) { await giveUp("EX2E.LiveLimitCancelled"); return; }
    if (res.timedOut)  { await giveUp("EX2E.LiveLimitTimedOut");  return; }
    if (res.error)     { await toast("EX2E.LiveStepFailed", { error: res.error }); return; }

    const v = res.value ?? null;
    if (v?.skipped) { await toast("EX2E.LiveVillainySkipped", { actor: data.actorName }); return; }
    if (!v || v.missing) { await giveUp("EX2E.LiveLimitMissing"); return; }
    if (v.done) await live.emit(cfg.result(v, data, { flowId, audience: audiences.all, t }));
  } catch (err) {
    console.error("exalted2e | ephemeral limit flow failed", err);
    try { await toast("EX2E.LiveStepFailed", { error: String(err?.message ?? err) }); } catch { /* ignore */ }
  } finally {
    live.flows.end(flowId);
  }
}
