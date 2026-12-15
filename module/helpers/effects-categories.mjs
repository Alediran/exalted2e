// Effect id (the `data-effect` value in tab-effects.hbs) -> category pill.
// Ids not listed here fall back to "special" (see categoryOf).
export const CHARM_EFFECT_CATEGORIES = {
  // Attack
  attack: "attack", attackBonus: "attack", attackSuccessMultiplier: "attack",
  extraSuccessMultiplier: "attack", attackSuccessBonus: "attack", moveBonus: "attack",
  rateBonus: "attack", extraActions: "attack", guaranteedHit: "attack",
  upgradeWeaponRange: "attack", supplementalKeywordInjection: "attack",
  combatDiceBonus: "attack", makesAttackUnexpected: "attack", firstAttackUnexpected: "attack",
  counterattackUnblockableVariant: "attack", rangeMultiplier: "attack",
  meleeRangeExtension: "attack", homingAttack: "attack", bypassAmmoConsumption: "attack",
  sendsWeaponToElsewhere: "attack",

  // Target
  targetPenalty: "target", targetEffect: "target", guaranteedKnockback: "target",
  automaticKnockdown: "target", statusApply: "target", essenceDrain: "target",
  targetWillpowerDrain: "target", capturesMalados: "target", transfersMalados: "target",

  // Defense
  perfectDefenseType: "defense", negatesCripplingEffect: "defense", statusImmunity: "defense",
  hazardImmunity: "defense", dvBonus: "defense", dvBonusFormula: "defense",
  dvPenaltyReduction: "defense", onslaughtPenaltyReduction: "defense", dvHalving: "defense",
  halvesParryDV: "defense", halveMDV: "defense", incomingAttackDicePenalty: "defense",
  onslaughtMultiplier: "defense", onslaughtToDVPenalty: "defense", ignoreDVPenalties: "defense",
  mentalDVBonus: "defense", shapingImmunity: "defense", limitBreakInfluenceImmunity: "defense",
  attackerMovement: "defense", intimacyProtection: "defense", majesticResistanceType: "defense",

  // Damage and soak
  soakBonus: "damage", woundReduction: "damage", minimumDamage: "damage",
  minimumDamageReduction: "damage", rawDamageBonus: "damage", rawDamageMultiplier: "damage",
  postSoakDamageBonus: "damage", postSoakDamageMultiplier: "damage",
  postSoakDamageReduction: "damage", postSoakDamageReductionPerMote: "damage",
  damageSuccessMultiplier: "damage", ignoreSoak: "damage", ignoresHardness: "damage",
  soakReductionOnHit: "damage", damageDrivenPenalty: "damage", harmImmaterial: "damage",
  spiritAggravatedDamage: "damage", creatureOfDarknessRawDamageReduction: "damage",

  // Health and healing
  healthGrant: "health", temporaryHealthLevels: "health", healingRoll: "health",
  healingRateMultiplier: "health",

  // Resources
  moteRecovery: "resources", overdriveMotes: "resources",
  convertsOverdriveToAttunement: "resources", motePoolBonus: "resources",
  moteLoan: "resources", willpowerGift: "resources", willpowerRecovery: "resources",
  virtueRecovery: "resources", virtueRollTrigger: "resources", maxPerfectUses: "resources",

  // Social and stats
  statBoost: "social", socialBonus: "social", abilityDiceBonus: "social",
  socialSuccessBonus: "social", socialSuccessMultiplier: "social",
  socialSuccessBonusFormula: "social", addAppearanceDice: "social",
  abilityMaxOverride: "social", wordsAsWorkshop: "social",

  // Special
  excellency: "special", essenceFlow: "special",
  isCountermagic: "special", speedModifier: "special", detectDematerialized: "special",
  joinBattleSuccessBonus: "special", targetNumberReduction: "special",
  grantsBackground: "special", linksNpcCompanion: "special", grantsInitiation: "special",
  grantsCelestialMA: "special", artifactAbilityReduction: "special",
  clockworkAutoSuccessConversion: "special", dynastyEffect: "special", hasMartyrOption: "special"
};

// Effects whose number input is always rendered and defaults to 1: the default
// value means "off", so it must not count as an active effect.
export const CHARM_EFFECT_OFF_VALUES = {
  attackSuccessMultiplier: "1", extraSuccessMultiplier: "1", rawDamageMultiplier: "1",
  postSoakDamageMultiplier: "1", damageSuccessMultiplier: "1", socialSuccessMultiplier: "1",
  healingRateMultiplier: "1", onslaughtMultiplier: "1", rangeMultiplier: "1"
};
