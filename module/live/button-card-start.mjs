// module/live/button-card-start.mjs
// Called where a small button card (DB flux, Gremlin Syndrome alert, declared Flurry) used to be posted.
// Returns true when it runs as an ephemeral prompt flow, or false when the caller must post the chat card
// instead (setting off, or nobody connected who could answer).

import { runButtonCardFlow } from "./button-card-flow.mjs";
import { liveFacade, liveFormat } from "./gate.mjs";

/**
 * @param {{ kind: "flux"|"gremlin"|"flurry", data: object, who: "gm"|"owners", actor?: Actor,
 *           fallback?: () => Promise<any> }} p
 *   `who`: "gm" prompts the connected GMs only (the card's button was GM-only); "owners" prompts the actor's
 *   owners and the GMs. `fallback` posts the chat card; the flow calls it when the prompt cannot be answered.
 * @returns {boolean}
 */
export function startButtonCardFlow({ kind, data, who, actor, fallback }) {
  const live = liveFacade();
  if (!live?.isEnabled?.()) return false;

  const prompt = who === "gm" ? (live.audienceGMs?.() ?? []) : (live.audienceForActors?.([actor]) ?? []);
  if (!prompt.length) {
    console.info(`exalted2e | ${kind} card uses the chat card: nobody connected can answer`);
    return false;
  }
  const selfId = globalThis.game.user.id;
  const deps = {
    live, t: liveFormat, selfId, fallback,
    audiences: { prompt, all: [...new Set([...prompt, selfId])] },
  };
  // Detached: the caller returns at once, as it does when it posts the card.
  runButtonCardFlow(deps, { kind, data }).catch(err => console.error("exalted2e | ephemeral button card flow crashed", err));
  return true;
}
