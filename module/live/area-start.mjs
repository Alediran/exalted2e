// module/live/area-start.mjs
// Called by rollAttack's area branch where the chat card used to be posted. Returns true when the attack
// runs as an ephemeral flow (no card), or false when the caller must post the card.

import { runAreaFlow } from "./area-flow.mjs";
import { showDice, liveFormat, liveAudience, liveFacade } from "./gate.mjs";

/**
 * Pure. The area attack needs at least one target and at least one target with someone who can answer.
 * @param {{ targetCount: number, responderCount: number }} ctx
 * @returns {{ supported: boolean, reasons: string[] }}
 */
export function ephemeralAreaSupport(ctx) {
  const reasons = [];
  if (!(ctx.targetCount > 0))    reasons.push("no-targets");
  if (!(ctx.responderCount > 0)) reasons.push("no-responder");
  return { supported: reasons.length === 0, reasons };
}

/**
 * @param {{ actor: Actor, attack: object, diceRoll?: Roll }} p  `attack` is the area attack snapshot that goes on the card
 */
export async function startEphemeralAreaAttack({ actor, attack, diceRoll = null }) {
  const live = liveFacade();
  if (!live?.isEnabled?.()) return false;

  // Prompts go to each target's owners and the GMs.
  const perTarget = {};
  const seen = new Set();
  for (const tg of attack.areaTargets ?? []) {
    if (!tg?.id || seen.has(tg.id)) continue;
    seen.add(tg.id);
    const target = game.actors.get(tg.id);
    perTarget[tg.id] = target ? (live.audienceForActors?.([target]) ?? []) : [];
  }
  const support = ephemeralAreaSupport({
    targetCount: seen.size,
    responderCount: Object.values(perTarget).filter(a => a.length > 0).length,
  });
  if (!support.supported) {
    console.info("exalted2e | area attack uses the chat card:", support.reasons.join(", "));
    return false;
  }

  const everyone = [...Object.values(perTarget).flat(), ...liveAudience([actor])];
  const deps = {
    live, t: liveFormat, selfId: game.user.id, showDice,
    typeLabel: id => {
      const key = `EX2E.Dmg${String(id ?? "").charAt(0).toUpperCase()}${String(id ?? "").slice(1)}`;
      return game.i18n.has?.(key) ? game.i18n.localize(key) : String(id ?? "");
    },
    audiences: { all: [...new Set(everyone)], gms: live.audienceGMs?.() ?? [], targets: perTarget },
  };
  // Detached: rollAttack returns at once, as it does when it posts the card.
  runAreaFlow(deps, { attack, diceRoll }).catch(err => console.error("exalted2e | ephemeral area flow crashed", err));
  return true;
}
