/**
 * Pure helpers for the Thaumaturgical Art item that wraps learned procedures.
 */

/** Degree the auto-added Art starts at: 1, or the procedure's minimum if higher. */
export function artDegreeForProcedure(procedure) {
  const min = Number(procedure?.system?.minDegree);
  return Number.isFinite(min) && min > 1 ? Math.min(3, Math.floor(min)) : 1;
}

/** True when the actor already owns the Art this procedure belongs to. */
export function actorHasArt(items, artName) {
  return items.some(i => i.type === "thaum-art" && i.system?.artName === artName);
}

/** Bare Art item data, used when the compendium has no matching Art. */
export function fallbackArtSource(artName, degree) {
  return { name: artName, type: "thaum-art", system: { artName, degree } };
}
