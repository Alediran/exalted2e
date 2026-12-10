// module/combat/resist-steps.mjs
// The work of the status resist and hazard resistance buttons, without any ChatMessage or button state.
// Both the chat-card handlers (module/hooks/chat-cards.mjs) and the ephemeral resist steps
// (module/live/resist-step-handlers.mjs) call these. Moved out of chat-cards.mjs without behavior change.
// Both write only to the resisting actor, so the caller must own it (or be a GM).

import { evaluateCharmFormula } from "../documents/item.mjs";
import { postNotice } from "../helpers/notice-cards.mjs";
import { statusResistOutcome, pickResistPool } from "../rolls/status-resist-math.mjs";
import { resolveHazardName } from "../data/region-behaviors/hazard-math.mjs";

/**
 * Roll the resist for a status an attack charm inflicted, then apply the status when it fails.
 * A pool of 0 or less fails on its own: no roll, an auto-fail notice.
 * @param {{ target: Actor, status: string, onFail: string, resistPool: string, storedDice?: number }} p
 *   storedDice is the dice count stored on the card; old cards fall back to the formula.
 * @returns {Promise<{ pool: number, successes: number, autoFail: boolean, resisted: boolean, applyStatus: boolean }>}
 */
export async function performStatusResist({ target, status, onFail, resistPool, storedDice }) {
  const negatesCrippling = onFail === "applyCrippling" &&
    target.items.some(i => i.type === "charm" && i.system.active && i.system.negatesCripplingEffect);

  const pool = pickResistPool(storedDice,
    () => evaluateCharmFormula(resistPool, target.getRollData() ?? {}, 0));
  const speaker = ChatMessage.getSpeaker({ actor: target });

  let successes = 0;
  if (pool > 0) {
    const { ExaltedRoll } = await import("../rolls/exalted-roll.mjs");
    const roll   = new ExaltedRoll({ pool, flavor: `${status} ${game.i18n.localize("EX2E.ResistRoll")}` });
    const result = await roll.evaluate();
    await result.present({ actor: target, speaker });
    successes = result.successes ?? 0;
  }

  const outcome = statusResistOutcome({ pool, successes, negatesCrippling });
  if (outcome.autoFail) {
    await postNotice("statusResistAutoFail", { name: target.name, status: status ?? "" }, { actor: target });
  }
  if (outcome.applyStatus) {
    const { _applyStatusEffect } = await import("../hooks/actor-lifecycle.mjs");
    await _applyStatusEffect(target, onFail, status);
  }
  return { pool, successes, ...outcome };
}

/**
 * Roll Stamina + Resistance against a hazard. At or above the difficulty the actor resists; below it the
 * hazard damage is rolled and applied.
 * @param {{ actor: Actor, damagePool: string, traumaType: string, difficulty: number, hazardName?: string }} p
 * @returns {Promise<{ resisted: boolean, successes: number, hits: number }|null>} null when the roll was not made (dialog closed)
 */
export async function performHazardResist({ actor, damagePool, traumaType, difficulty, hazardName }) {
  const { ExaltedRoll } = await import("../rolls/exalted-roll.mjs");

  const result = await ExaltedRoll.rollAttributeAbility(actor, "stamina", "resistance");
  if (!result) return null;

  const regionName = resolveHazardName(hazardName, "");
  if (result.successes >= difficulty) {
    await postNotice("hazardResisted", { actor: actor.name, hazard: regionName }, { actor });
    return { resisted: true, successes: result.successes, hits: 0 };
  }

  const rollData  = actor.getRollData?.() ?? {};
  const poolSize  = Math.max(1, evaluateCharmFormula(damagePool, rollData, 5));
  const dmgRoll   = new ExaltedRoll({ pool: poolSize, flavor: regionName, actorName: actor.name, cardFamily: "combat" });
  const dmgResult = await dmgRoll.evaluate();
  await dmgResult.present({ actor, speaker: ChatMessage.getSpeaker({ actor }) });
  if (dmgResult.successes > 0) {
    await actor.applyDamage(dmgResult.successes, traumaType);
  }
  await postNotice("hazardDamage", {
    actor:      actor.name,
    hits:       dmgResult.successes,
    traumaType,
    hazard:     regionName,
  }, { actor });
  return { resisted: false, successes: result.successes, hits: dmgResult.successes };
}
