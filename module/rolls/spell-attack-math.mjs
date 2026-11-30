/**
 * Pure damage math for spell attacks (rolls/spell-attack.mjs).
 * Mirrors the weapon pipeline: soak lookup from rollAttack
 * (exalted-roll.mjs), Hardness from computeAttackOutcome (attack-math.mjs),
 * soak and minimum damage from the damage-roll handler (hooks/chat-cards.mjs).
 * No Foundry globals, so Vitest can load it directly.
 */

const _n = v => Number(v) || 0;

/**
 * Soak and Hardness a target applies against a spell attack.
 * @param {object} target       Actor-like object ({ type, system })
 * @param {string} damageType   "bashing" | "lethal" | "aggravated"
 * @param {object} [opts]
 * @param {boolean} [opts.ignoresArmor=false]  remove the armor part of soak
 * @param {object}  [opts.attackerBonuses={}]  attacker's system.bonuses
 * @returns {{ soak: number, hardness: number }}
 */
export function spellTargetSoak(target, damageType = "lethal", { ignoresArmor = false, attackerBonuses = {} } = {}) {
  const sys = target?.system ?? {};
  let soak = 0;
  let armor = 0;
  let hardness = 0;
  if (target?.type === "character") {
    soak     = _n(sys.totalSoak?.[damageType]);
    armor    = _n(sys.armorSoak?.[damageType]);
    hardness = _n(sys.hardness);
  } else if (target?.type === "npc") {
    soak     = _n(sys.combat?.soak?.[damageType]);
    hardness = _n(sys.combat?.hardness);
  }
  // Attacker-side soak reduction first, as in rollAttack.
  if (damageType === "bashing") {
    soak = Math.max(0, soak - _n(attackerBonuses?.attackerSoakReductionBashing));
  } else if (damageType !== "aggravated") {
    soak = Math.max(0, soak - _n(attackerBonuses?.attackerSoakReductionLethal));
  }
  if (ignoresArmor) soak -= armor;
  // Aggravated damage bypasses Hardness.
  if (damageType === "aggravated") hardness = 0;
  return { soak: Math.max(0, soak), hardness: Math.max(0, hardness) };
}

/**
 * Post-soak damage pool for one spell-attack target.
 * Raw damage equal to or below Hardness stops the attack. Otherwise the pool is
 * raw minus soak, but never below the minimum (Overwhelming, at least 1).
 * @param {object} p
 * @param {number} p.raw            raw damage dice (formula result)
 * @param {number} [p.soak=0]
 * @param {number} [p.hardness=0]
 * @param {number} [p.minimum=1]    Overwhelming; values below 1 count as 1
 * @returns {{ hardnessStops: boolean, pool: number, minApplied: boolean }}
 */
export function spellDamageAfterSoak({ raw = 0, soak = 0, hardness = 0, minimum = 1 } = {}) {
  const r = Math.max(0, Math.floor(_n(raw)));
  if (r <= 0) return { hardnessStops: false, pool: 0, minApplied: false };
  // Raw damage must be higher than Hardness to cause any damage.
  if (r <= _n(hardness)) return { hardnessStops: true, pool: 0, minApplied: false };
  const floor = Math.max(1, Math.floor(_n(minimum)));
  const after = r - Math.max(0, _n(soak));
  return { hardnessStops: false, pool: Math.max(after, floor), minApplied: after < floor };
}
