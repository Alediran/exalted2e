// module/combat/limit-break-steps.mjs
// The work of the Limit Break Full / Partial buttons, without any ChatMessage.
// Both the chat-card handler (_resolveLimitBreak in module/hooks/chat-cards.mjs) and the ephemeral
// step (module/live/limit-step-handlers.mjs) call this. Moved out of chat-cards.mjs without behavior change.
// It writes only to the breaking actor, so the caller must own it (or be a GM).

import { EX2E } from "../config.mjs";
import { buildLimitBreakEffectData } from "./limit-break-effect.mjs";

/**
 * Reset Limit, regain willpower on a Full Break, and stamp the scene-duration break effect.
 * The effect is flagged charmDuration "oneScene", so clearSceneCharms removes it at scene end.
 * A second call never stamps a second effect.
 * @param {{ actor: Actor, choice: "full"|"partial", virtueFlawId: string|null, virtueRating: number }} p
 * @returns {Promise<{ choice: string, virtueRating: number, willpowerGained: number, virtueFlaw: Item|null, localizedVirtue: string }>}
 */
export async function performLimitBreak({ actor, choice, virtueFlawId, virtueRating }) {
  const updates = { "system.limit": 0 };
  let willpowerGained = 0;

  if (choice === "full" && virtueRating > 0) {
    const current = actor.system.willpower.value ?? 0;
    const max     = actor.system.willpower.max   ?? 0;
    const next    = Math.min(current + virtueRating, max);
    updates["system.willpower.value"] = next;
    willpowerGained = Math.max(0, next - current);
  }

  await actor.update(updates);

  const virtueFlaw = actor.items.get(virtueFlawId) ?? null;
  const localizedVirtue = virtueFlaw
    ? game.i18n.localize(EX2E.virtues[virtueFlaw.system.baseVirtue] ?? "")
    : "";

  // Dedup guard: never stamp twice (e.g. if the break is resolved more than once).
  if (virtueFlaw && !actor.effects.some(e => e.flags?.exalted2e?.limitBreakEffect)) {
    const aeName = game.i18n.format("EX2E.LimitBreakAEName", { virtue: localizedVirtue });
    await actor.createEmbeddedDocuments("ActiveEffect", [
      buildLimitBreakEffectData(virtueFlaw, aeName),
    ]);
  }

  return { choice, virtueRating, willpowerGained, virtueFlaw, localizedVirtue };
}
