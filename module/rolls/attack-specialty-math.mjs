// Pure helpers (no Foundry globals) for the attack dialog Specialty pick.

/**
 * Ability key a weapon attack mode rolls with. Single source of truth for rollAttack.
 * Ranged: archery, or thrown with the Thrown tag; melee when range is 0.
 * Natural forces Martial Arts; the Martial Arts tag uses it only when higher than the base ability.
 * @param {object} mode
 * @param {{abilities: object}} sys  actor system data (needs .abilities)
 * @returns {string}
 */
export function modeAbilityKey(mode, { abilities } = {}) {
  const isMelee = mode?.effectiveRange === 0;
  const baseAbility = isMelee ? "melee" : (mode?.tags?.includes("Thrown") ? "thrown" : "archery");
  const baseAbilVal = abilities?.[baseAbility]?.value ?? 0;
  const hasNaturalTag = mode?.tags?.includes("Natural");
  const hasMATag      = mode?.tags?.includes("Martial Arts");
  const maVal         = abilities?.martialArts?.value ?? 0;
  const useMA         = hasNaturalTag || (hasMATag && maVal > baseAbilVal);
  return useMA ? "martialArts" : baseAbility;
}

/**
 * Named specialties of the ability a mode uses, as [{name, value}].
 * Empty for instant charm weapons (the charm gives the whole pool) and area attacks (no roll).
 */
export function specialtiesForMode(actor, mode, { instant = false, isAreaAttack = false } = {}) {
  if (instant || isAreaAttack) return [];
  const abilities = actor?.system?.abilities ?? {};
  const key = modeAbilityKey(mode, { abilities });
  return (abilities[key]?.specialties ?? [])
    .filter(s => s?.name?.trim())
    .map(s => ({ name: s.name, value: s.value || 1 }));
}
