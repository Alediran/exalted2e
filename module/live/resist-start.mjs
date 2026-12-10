// module/live/resist-start.mjs
// Called where a resist card used to be posted. Returns true when the resist runs as an ephemeral
// prompt flow, or false when the caller must post the chat card instead (setting off, or nobody
// connected who could answer).

import { runResistFlow } from "./resist-flow.mjs";
import { liveFacade, liveFormat } from "./gate.mjs";

/**
 * @param {{ kind: "status"|"hazard", data: object, actor: Actor }} p  `data` is the card data; `actor` is the resisting actor
 * @returns {boolean}
 */
export function startResistFlow({ kind, data, actor }) {
  const live = liveFacade();
  if (!live?.isEnabled?.()) return false;

  // Only the resisting actor's owners and the GMs may answer. Never the attacker.
  const prompt = live.audienceForActors?.([actor]) ?? [];
  if (!prompt.length) {
    console.info("exalted2e | resist uses the chat card: nobody connected can answer");
    return false;
  }
  const selfId = globalThis.game.user.id;
  const deps = {
    live, t: liveFormat, selfId,
    audiences: { prompt, all: [...new Set([...prompt, selfId])] },
  };
  // Detached: the caller returns at once, as it does when it posts the card.
  runResistFlow(deps, { kind, data }).catch(err => console.error("exalted2e | ephemeral resist flow crashed", err));
  return true;
}
