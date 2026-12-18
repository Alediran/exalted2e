// Pure helper: the rows of the Social Attacks table (no Foundry imports).

/** Attribute sets the tone of the attack. */
export const SOCIAL_ATTRIBUTES = [
  { key: "charisma",     labelKey: "EX2E.AttrCharisma",     styleKey: "EX2E.SocialStyleHonest" },
  { key: "manipulation", labelKey: "EX2E.AttrManipulation", styleKey: "EX2E.SocialStyleGuile" },
];

/** Ability sets who the attack reaches. */
export const SOCIAL_ABILITIES = [
  { key: "investigation", labelKey: "EX2E.AbilityInvestigation", targetKey: "EX2E.SocialTargetOne" },
  { key: "performance",   labelKey: "EX2E.AbilityPerformance",   targetKey: "EX2E.SocialTargetAll" },
  { key: "presence",      labelKey: "EX2E.AbilityPresence",      targetKey: "EX2E.SocialTargetOne" },
];

/**
 * One row per attribute + ability pair.
 * @param {object} system  actor system data (attributes and abilities with `.value`)
 */
export function buildSocialAttackRows(system) {
  const rows = [];
  for (const attr of SOCIAL_ATTRIBUTES) {
    for (const abil of SOCIAL_ABILITIES) {
      const a = Number(system?.attributes?.[attr.key]?.value) || 0;
      const b = Number(system?.abilities?.[abil.key]?.value) || 0;
      rows.push({
        attribute:  attr.key,
        ability:    abil.key,
        attrLabel:  attr.labelKey,
        abilLabel:  abil.labelKey,
        styleKey:   attr.styleKey,
        targetKey:  abil.targetKey,
        pool:       a + b,
      });
    }
  }
  return rows;
}
