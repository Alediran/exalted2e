// module/live/button-card-flow.mjs
// One generic ephemeral flow for the small "one button" cards: the DB flux card, the Gremlin Syndrome
// alert, the Blasphemy alert, the per-unit Roll Exhaustion prompt and the declared Flurry card. One prompt to the audience, one step run by whoever answers, an
// optional result toast. The flurry asks again after every attack until the attacks are used up.
// Runs on the client that started it (the flow owner). Pure orchestration: every Foundry call comes in
// through `deps`.
//
// If the first prompt can never be answered (cancelled, timed out, nothing to act on), the flow posts the
// old chat card through `deps.fallback`, so the card is never lost.

import {
  BTN_STEP, fluxPromptFields, fluxResultFields, gremlinPromptFields, blasphemyPromptFields, flurryPromptFields, exhaustionPromptFields, buttonNoticeFields,
} from "./builders.mjs";

// A flurry attack that was not rolled (the attack dialog was closed) is offered again, this many extra times.
export const FLURRY_EXTRA_ROUNDS = 3;

const keys = prefix => ({
  cancelled: `EX2E.Live${prefix}Cancelled`, timedOut: `EX2E.Live${prefix}TimedOut`,
  missing: `EX2E.Live${prefix}Missing`, skipped: `EX2E.Live${prefix}Skipped`,
});

export const BUTTON_KINDS = {
  flux: {
    family: "status", icon: "fa-solid fa-fire", step: BTN_STEP.FLUX, keys: keys("Flux"),
    prompt: (d, ctx) => fluxPromptFields(d, ctx),
    result: (v, d, ctx) => fluxResultFields({ ...v, actorName: d.actorName }, ctx),
  },
  gremlin: {
    family: "system", icon: "fa-solid fa-skull", step: BTN_STEP.GREMLIN, keys: keys("Gremlin"),
    prompt: (d, ctx) => gremlinPromptFields(d, ctx),
    result: null,   // the step handler already posted the gremlinConverted notice
  },
  blasphemy: {
    family: "system", icon: "fa-solid fa-triangle-exclamation", step: BTN_STEP.BLASPHEMY, keys: keys("Blasphemy"),
    prompt: (d, ctx) => blasphemyPromptFields(d, ctx),
    result: null,   // rollBlasphemySensing posts its own sensing notices
  },
  exhaustion: {
    family: "attack", icon: "fa-solid fa-heart-pulse", step: BTN_STEP.EXHAUSTION, keys: keys("Exhaustion"),
    prompt: (d, ctx) => exhaustionPromptFields(d, ctx),
    result: null,   // rollExhaustion shows its own unit action toast
  },
  flurry: {
    family: "attack", icon: "fa-solid fa-list-ol", step: BTN_STEP.FLURRY,
    keys: { ...keys("Flurry"), expired: "EX2E.LiveFlurryExpired", retryCap: "EX2E.LiveFlurryRetryCap" },
    initState: () => ({ used: new Set() }),
    rounds: d => d.attacks.length + FLURRY_EXTRA_ROUNDS,
    prompt: (d, ctx, state) => flurryPromptFields({ ...d, attacks: d.attacks.filter(a => !state.used.has(a.index)) }, ctx),
    result: null,   // the attack flows show their own toasts
    // Ask again while attacks are left. An attack that did not fire stays on the list.
    next: (v, d, state) => {
      if (v.fired) state.used.add(v.index);
      return d.attacks.some(a => !state.used.has(a.index));
    },
  },
};

/**
 * @param {object} deps  { live, t, selfId, audiences:{ prompt, all }, fallback? }
 * @param {{ kind: "flux"|"gremlin"|"blasphemy"|"exhaustion"|"flurry", data: object }} input  `data` is the card data
 */
export async function runButtonCardFlow(deps, { kind, data }) {
  const { live, t, audiences } = deps;
  const cfg = BUTTON_KINDS[kind];
  const state = cfg.initState?.() ?? {};
  const flow = live.flows.create({ ownerUserId: deps.selfId, family: cfg.family });
  const flowId = flow.id;
  const noticeData = { actor: data.actorName };
  const toast = (key, d = noticeData) =>
    live.emit(buttonNoticeFields(key, d, { flowId, audience: audiences.all, t, family: cfg.family, icon: cfg.icon }));
  let round = 0;
  // Nobody could take the prompt: say so and, if it was the first one, put the card in chat.
  const giveUp = async key => {
    await toast(key);
    if (round === 0 && deps.fallback) {
      try { await deps.fallback(); } catch (err) { console.error("exalted2e | button card fallback failed", err); }
    }
  };

  try {
    const maxRounds = cfg.rounds?.(data) ?? 1;
    for (; round < maxRounds; round++) {
      const answer = await live.ask(cfg.prompt(data, { flowId, audience: audiences.prompt, t }, state));
      if (answer.cancelled) { await giveUp(cfg.keys.cancelled); return; }

      const res = await live.awaitResult(flowId, cfg.step);
      live.clearClaim?.(flowId);
      if (res.cancelled) { await giveUp(cfg.keys.cancelled); return; }
      if (res.timedOut)  { await giveUp(cfg.keys.timedOut);  return; }
      if (res.error)     { await toast("EX2E.LiveStepFailed", { error: res.error }); return; }

      const v = res.value ?? null;
      if (v?.skipped) { await toast(cfg.keys.skipped); return; }
      if (v?.expired) { await toast(cfg.keys.expired); return; }
      if (!v || v.missing) { await giveUp(cfg.keys.missing); return; }
      if (v.done) {
        if (cfg.result) await live.emit(cfg.result(v, data, { flowId, audience: audiences.all, t }));
        if (!cfg.next?.(v, data, state)) return;
      }
    }
    if (cfg.keys.retryCap) await toast(cfg.keys.retryCap);
  } catch (err) {
    console.error("exalted2e | ephemeral button card flow failed", err);
    try { await toast("EX2E.LiveStepFailed", { error: String(err?.message ?? err) }); } catch { /* ignore */ }
  } finally {
    live.flows.end(flowId);
  }
}
