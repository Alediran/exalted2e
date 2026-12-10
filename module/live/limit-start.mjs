// module/live/limit-start.mjs
// Called where a Limit Break or Act of Villainy card used to be posted. Returns true when it runs as an
// ephemeral prompt flow, or false when the caller must post the chat card instead (setting off, or nobody
// connected who could answer).

import { runLimitFlow } from "./limit-flow.mjs";
import { liveFacade, liveFormat } from "./gate.mjs";

/**
 * @param {{ kind: "break"|"villainy", data: object, actor: Actor, fallback?: () => Promise<any> }} p
 *   `fallback` posts the chat card; the flow calls it when the prompt cannot be answered.
 * @returns {boolean}
 */
export function startLimitFlow({ kind, data, actor, fallback }) {
  const live = liveFacade();
  if (!live?.isEnabled?.()) return false;

  // Only the actor's owners and the GMs may answer (the same people who may press the card buttons).
  const prompt = live.audienceForActors?.([actor]) ?? [];
  if (!prompt.length) {
    console.info("exalted2e | limit break and villainy use the chat card: nobody connected can answer");
    return false;
  }
  const selfId = globalThis.game.user.id;
  const deps = {
    live, t: liveFormat, selfId, fallback,
    audiences: { prompt, all: [...new Set([...prompt, selfId])] },
  };
  // Detached: the caller returns at once, as it does when it posts the card.
  runLimitFlow(deps, { kind, data }).catch(err => console.error("exalted2e | ephemeral limit flow crashed", err));
  return true;
}
