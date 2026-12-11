// module/combat/area-steps.mjs
// The work of the area attack card buttons (resist roll, apply damage, remove template), without any
// ChatMessage or button state. Both the chat-card handlers (module/hooks/chat-cards.mjs) and the
// ephemeral area flow call these. Moved out of chat-cards.mjs without behavior change.
// Foundry-only pieces are loaded lazily or injected through `deps` so Vitest can import this file.

/**
 * Roll a target's resist against an area attack.
 * The pool string ("stamina+resistance") is parsed against the target's roll data; at least 1 die.
 * @param {{ target: Actor, areaResist: { pool?: string, difficulty?: number } }} p
 * @param {{ roll?: (pool: number) => Promise<{ successes?: number }> }} [deps] roll defaults to ExaltedRoll
 * @returns {Promise<{ successes: number, passed: boolean, result: object }>}
 */
export async function performAreaResist({ target, areaResist }, deps = {}) {
  const rollData = target.getRollData?.() ?? {};
  const poolStr = areaResist?.pool ?? "stamina+resistance";
  let pool = 0;
  for (const part of poolStr.split("+")) {
    const key = part.trim();
    pool += rollData.attributes?.[key]?.value
         ?? rollData.abilities?.[key]?.value
         ?? (Number(rollData[key]) || 0);
  }
  pool = Math.max(1, pool);

  let roll = deps.roll;
  if (!roll) {
    const { ExaltedRoll } = await import("../rolls/exalted-roll.mjs");
    roll = (n) => new ExaltedRoll({ pool: n }).evaluate();
  }
  const result = await roll(pool);
  const successes = result.successes ?? 0;
  const passed = successes >= (areaResist?.difficulty ?? 1);
  return { successes, passed, result };
}

/** Final damage one target takes: "reduce" subtracts the resist successes (minimum 0); anything else is the raw damage. */
export function areaFinalDamage({ rawDamage, effect, successes }) {
  return effect === "reduce" ? Math.max(0, rawDamage - successes) : rawDamage;
}

/**
 * Apply area damage to one target. Does nothing (returns null) when the damage is 0 or less.
 * @param {{ target: Actor, damage: number, damageType: string, deps?: { deepClone?: Function } }} p
 * @returns {Promise<{ targetId: string, targetName: string, before: object } | null>}
 *   `before` is the target's health from before the damage (same approach as the ephemeral attack apply step).
 */
export async function performAreaApply({ target, damage, damageType, deps = {} }) {
  if (!(damage > 0)) return null;
  const deepClone = deps.deepClone ?? (o => foundry.utils.deepClone(o));
  const before = deepClone(target._source.system.health);
  await target.applyDamage(damage, damageType);
  return { targetId: target.id, targetName: target.name, before };
}

/** Delete the area template Region from the active scene. Returns false when there is nothing to delete. */
export async function removeAreaTemplate({ regionId }) {
  if (!regionId || !canvas.scene) return false;
  await canvas.scene.deleteEmbeddedDocuments("Region", [regionId]);
  return true;
}
