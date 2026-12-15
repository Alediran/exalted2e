/** Add a tag to a mode's tag list. Returns a new array, or null when nothing should change. */
export function addUniqueTag(tags, tag) {
  if (!tag) return null;
  const list = Array.isArray(tags) ? tags : [];
  if (list.includes(tag)) return null;
  return [...list, tag];
}

const TABS = ["tabModes", "tabArtifact", "tabDescription"];

/** Pick the tab to show. The Artifact tab exists only for artifact weapons. */
export function resolveWeaponTab(active, isArtifact) {
  if (!TABS.includes(active)) return "tabModes";
  if (active === "tabArtifact" && !isArtifact) return "tabModes";
  return active;
}

/** Melee or ranged. An unset type is guessed from the range, as the system did before the field existed. */
export function effectiveWeaponType(mode) {
  if (mode?.weaponType === "melee" || mode?.weaponType === "ranged") return mode.weaponType;
  return (mode?.range ?? 0) > 0 ? "ranged" : "melee";
}

/** True when the weapon has modes and every one is ranged (for example a bow). Mixed weapons count as melee. */
export function isRangedOnly(modes) {
  const list = Array.isArray(modes) ? modes : [];
  return list.length > 0 && list.every(m => effectiveWeaponType(m) === "ranged");
}

/**
 * Which stat fields a mode card shows.
 * Melee hides Range. Ranged hides Defense, Shield and Overwhelming.
 * Min Martial Arts shows only with the Martial Arts tag.
 * Defense is always hidden for Ranged. Other hidden fields still show when they hold a non-default value.
 */
export function modeFieldVisibility(mode) {
  const ranged = effectiveWeaponType(mode) === "ranged";
  const set = (v, base = 0) => (v ?? base) !== base;
  return {
    type:           ranged ? "ranged" : "melee",
    range:          ranged || set(mode?.range),
    defense:        !ranged,
    shieldTag:      !ranged || set(mode?.shieldTag),
    shieldMobility: !ranged || set(mode?.shieldMobility),
    martialArts:    (mode?.tags ?? []).includes("Martial Arts"),
    overwhelming:   !ranged || set(mode?.overwhelming, 1) || (mode?.tags ?? []).includes("Overwhelming")
  };
}
