/** Leading integer of a free-text damage string (e.g. "3 lethal" -> 3); else 0. */
export function parseAfflictionDamage(str) {
  const n = parseInt(str, 10);
  return Number.isNaN(n) ? 0 : Math.max(0, n);
}

/** Net poison damage after resistance successes, floored at 0. */
export function poisonNetDamage(damageValue, resistanceSuccesses) {
  return Math.max(0, (parseInt(damageValue) || 0) - (parseInt(resistanceSuccesses) || 0));
}

const DAMAGE_TYPE_KEYS = {
  bashing:    "EX2E.DamageBashing",
  lethal:     "EX2E.DamageLethal",
  aggravated: "EX2E.DamageAggravated",
};

/**
 * Localized damage-type label for a poison card. Raw string for an unknown
 * type, "" for undefined. `i18n` is game.i18n (injected so this module stays
 * Foundry-free).
 */
export function damageTypeLabel(type, i18n) {
  const key = DAMAGE_TYPE_KEYS[type];
  return key ? i18n.localize(key) : String(type ?? "");
}

/**
 * Damage-type label for the middle of a sentence ("3 daño letal tras
 * resistencia"). Same lookup as damageTypeLabel, then lower-cased in the
 * current language. Use damageTypeLabel for a standalone label.
 * @param {string|undefined} type
 * @param {{ localize: Function, lang?: string }} i18n  game.i18n
 */
export function damageTypeInline(type, i18n) {
  return damageTypeLabel(type, i18n).toLocaleLowerCase(i18n?.lang);
}
