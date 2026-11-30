/**
 * Pure decision + pool math for the hazard-damage region behavior, extracted so
 * the branching is unit-testable without Foundry. The behavior injects its own
 * `evaluate` (evaluateCharmFormula) so this module stays Foundry-free.
 */

/**
 * Which hazard outcome applies to an actor entering / starting a turn in a hazard.
 * @returns {"immune"|"resist"|"apply"}
 */
export function hazardAction({ immune, hasPlayerOwner, resistDifficulty }) {
  if (immune) return "immune";
  if (hasPlayerOwner && resistDifficulty > 0) return "resist";
  return "apply";
}

/** Damage pool size, floored at 1. `evaluate(formula, rollData, fallback)`. */
export function hazardPoolSize(damagePool, rollData, evaluate) {
  return Math.max(1, evaluate(damagePool, rollData, 5));
}

const TRAUMA_LABEL_KEYS = {
  bashing:    "EX2E.DamageBashing",
  lethal:     "EX2E.DamageLethal",
  aggravated: "EX2E.DamageAggravated",
};

/** Lang key for a hazard trauma type, or null when the type is unknown. */
export function hazardTraumaLabelKey(traumaType) {
  return TRAUMA_LABEL_KEYS[traumaType] ?? null;
}

/**
 * Chat text for hazard damage, or null when nothing was dealt (0 hits).
 * `i18n` is game.i18n (injected so this module stays Foundry-free).
 */
export function hazardDamageMessage({ actorName, hits, traumaType, hazardName }, i18n) {
  if (!(hits > 0)) return null;
  const type = hazardTraumaInline(traumaType, i18n);
  return i18n.format("EX2E.HazardDamageMsg", { actor: actorName, hits, type, hazard: hazardName });
}

/** Trauma label lower-cased for use inside a sentence ("2 letal damage"). */
export function hazardTraumaInline(traumaType, i18n) {
  return hazardTraumaLabel(traumaType, i18n).toLocaleLowerCase(i18n?.lang);
}

/**
 * Trauma line on the resistance card ("Daño letal" / "Lethal damage"). The
 * type is lower-cased inside the template, then the first letter of the whole
 * line is capitalized, so it reads right in either word order.
 */
export function hazardTraumaLine(traumaType, i18n) {
  const line = i18n.format("EX2E.HazardTraumaLine", { type: hazardTraumaInline(traumaType, i18n) });
  return line.charAt(0).toLocaleUpperCase(i18n?.lang) + line.slice(1);
}

/** Localized trauma label; raw string for unknown types, "" for undefined. */
export function hazardTraumaLabel(traumaType, i18n) {
  const key = hazardTraumaLabelKey(traumaType);
  return key ? i18n.localize(key) : String(traumaType ?? "");
}

/**
 * Hazard name for the resist handler (hooks/chat-cards.mjs). The migrated
 * card carries it on the button as data-hazard-name; cards posted before the
 * Phase 2 migration only have it as `.roll-flavor` text. Empty → "Hazard".
 */
export function resolveHazardName(dataName, legacyFlavorText) {
  const fromData = String(dataName ?? "").trim();
  if (fromData) return fromData;
  const fromFlavor = String(legacyFlavorText ?? "").trim();
  return fromFlavor || "Hazard";
}
