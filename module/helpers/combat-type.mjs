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
