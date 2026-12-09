// module/helpers/charm-defaults.mjs
// Defaults for a brand-new charm created on an actor. Pure: no Foundry globals.

/** Exalt types whose Excellencies and charms key to an attribute, not an ability. */
const ATTRIBUTE_BASED = new Set(["lunar", "alchemical"]);

/**
 * The ability or attribute key a new charm should start with, or null to keep the schema default.
 * Only a fully new charm gets it: source data that already names an ability (a compendium copy,
 * a drop from another actor) keeps its own.
 * @param {string|undefined} exaltType  the owning actor's exalt type
 * @param {object|undefined} sourceData the data the item is created from
 * @returns {string|null}
 */
export function defaultNewCharmAbility(exaltType, sourceData) {
  if (!ATTRIBUTE_BASED.has(exaltType)) return null;
  const given = sourceData?.system?.ability;
  if (given !== undefined && given !== null) return null;
  return "strength";
}
