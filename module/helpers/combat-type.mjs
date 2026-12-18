// Pure helpers for the encounter type (physical / social / mass). No Foundry imports.

export const COMBAT_TYPES = ["physical", "social", "mass"];

export const COMBAT_TYPE_META = {
  physical: { icon: "fa-swords",   labelKey: "EX2E.CombatTypePhysical", joinKey: "EX2E.JoinBattle" },
  social:   { icon: "fa-comments", labelKey: "EX2E.CombatTypeSocial",   joinKey: "EX2E.JoinDebate" },
  mass:     { icon: "fa-flag",     labelKey: "EX2E.CombatTypeMass",     joinKey: "EX2E.JoinBattle" },
};

/** Unknown or missing values count as physical, so old encounters keep working. */
export function normalizeCombatType(value) {
  return COMBAT_TYPES.includes(value) ? value : "physical";
}

/** Lang key for the join roll: social combats call it Join Debate. */
export function joinRollLabelKey(type) {
  return COMBAT_TYPE_META[normalizeCombatType(type)].joinKey;
}

/** Units only belong in a mass combat. */
export function canAddCombatant(type, actorType) {
  return actorType !== "unit" || normalizeCombatType(type) === "mass";
}

// ── Quickbar actions per encounter type ──────────────────────────────────────

/** Wheel title key per type. */
export const WHEEL_TITLE_KEY = {
  physical: "EX2E.TickWheelTitle",
  social:   "EX2E.TickWheelTitleSocial",
  mass:     "EX2E.TickWheelTitleMass",
};
export function wheelTitleKey(type) {
  return WHEEL_TITLE_KEY[normalizeCombatType(type)];
}

/**
 * Social combat actions (Speed / DV penalty). `move`, `dash`, `guard` and `inactive`
 * override the physical entries; the rest are social only.
 * `socialAttack` is the Attack button: it opens the social attack dialog, then commits this action.
 */
export const SOCIAL_ACTIONS = {
  move:          { speed: 0, dvMod: 0 },
  dash:          { speed: 3, dvMod: 3 },
  guard:         { speed: 3, dvMod: 0 },
  inactive:      { speed: 3, dvMod: 0 },
  monologue:     { labelKey: "EX2E.ActionMonologue",     icon: "fa-solid fa-comment-dots", speed: 3, dvMod: 2, preset: true,  isFlurry: false, abortable: false },
  miscellaneous: { labelKey: "EX2E.ActionMiscellaneous", icon: "fa-solid fa-ellipsis",     speed: 5, dvMod: 2, preset: false, isFlurry: false, abortable: false },
  socialAttack:  { labelKey: "EX2E.ActionSocialAttack",  icon: "fa-solid fa-comments",     speed: 5, dvMod: 2, preset: false, isFlurry: false, abortable: false, attackOnly: true },
};

/** Order of the social quickbar buttons (after the Social Attack button). */
export const SOCIAL_ACTION_ORDER = ["move", "dash", "guard", "inactive", "monologue", "miscellaneous"];

/** Physical actions that do not appear in a mass combat. */
const MASS_HIDDEN = new Set(["aim"]);

/**
 * Config for one quickbar action under an encounter type.
 * @returns {object|null} merged config, or null when the action is unavailable.
 */
export function actionConfigFor(type, key, baseActions) {
  const t = normalizeCombatType(type);
  if (t === "social") {
    const over = SOCIAL_ACTIONS[key];
    if (!over) return null;
    return { ...(baseActions?.[key] ?? {}), ...over };
  }
  if (t === "mass" && MASS_HIDDEN.has(key)) return null;
  return baseActions?.[key] ?? null;
}

/** Ordered [key, cfg] pairs for the quickbar action buttons (excludes the attack-only entry). */
export function actionListFor(type, baseActions) {
  const t = normalizeCombatType(type);
  if (t === "social") {
    return SOCIAL_ACTION_ORDER.map(k => [k, actionConfigFor(t, k, baseActions)]);
  }
  return Object.entries(baseActions ?? {})
    .filter(([k, c]) => !c.clinchOnly && actionConfigFor(t, k, baseActions))
    .map(([k]) => [k, actionConfigFor(t, k, baseActions)]);
}
