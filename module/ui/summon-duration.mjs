// Pure binding-duration math + text for the demon and ghost summon cards.
// Foundry-free: callers pass game.i18n.

const UNIT_KEYS = {
  week:  ["EX2E.SummonDurationWeek",  "EX2E.SummonDurationWeeks"],
  month: ["EX2E.SummonDurationMonth", "EX2E.SummonDurationMonths"],
  year:  ["EX2E.SummonDurationYear",  "EX2E.SummonDurationYears"],
};

/** Ghost binding term: casterWp x essence weeks, at least 1. */
export function ghostBindingTerm({ casterWp, essence }) {
  return { unit: "week", count: Math.max(1, casterWp * essence) };
}

/**
 * Localized duration text ("2 weeks" / "2 semanas"). Null when there is no
 * term or the unit is unknown. `i18n` is game.i18n.
 */
export function formatBindingDuration(term, i18n) {
  if (!term) return null;
  const keys = UNIT_KEYS[term.unit];
  if (!keys) return null;
  return i18n.format(term.count === 1 ? keys[0] : keys[1], { count: term.count });
}
