/**
 * Rating of the first Background item of `backgroundType` among `items`,
 * clamped to 0..max. Returns 0 when the actor has no such Background.
 * Pure — accepts any iterable of item-like objects ({ type, system }).
 */
export function findBackgroundRating(items, backgroundType, max = 5) {
  for (const i of items ?? []) {
    if (i?.type === "background" && i.system?.backgroundType === backgroundType) {
      return Math.max(0, Math.min(max, Number(i.system?.value) || 0));
    }
  }
  return 0;
}
