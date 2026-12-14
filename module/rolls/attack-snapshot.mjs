// module/rolls/attack-snapshot.mjs
// Pure: builds the attack snapshot object that rollAttack stores on the chat card
// (flags.exalted2e.attack) and that the ephemeral flow will keep in memory.
// No Foundry globals. Anything that needs one comes in through ctx.

import {
  getMinimumDamageFromCharms, aggregateRawDamageBonusFromCharms, getEssenceDrainFromCharms,
  getTargetWillpowerDrainFromCharms, getExtraSuccessMultiplierFromCharms, getRawDamageMultiplierFromCharms,
  getPostSoakDamageMultiplierFromCharms, getDamageSuccessMultiplierFromCharms, getIgnoreSoakFromCharms,
  getHarmImmaterialFromCharms, hasUpgradeWeaponRangeFromCharms,
} from "./charm-passive-math.mjs";

/**
 * @param {object} ctx  everything the snapshot reads (see the destructuring below)
 * @returns {object} the attack snapshot
 */
export function buildAttackSnapshot(ctx) {
  const {
    actor, sys, rollData, evalInt, options, weaponId, modeIndex, mode, displayName,
    result, displaySuccesses, externalPenalty, dialogResult, totalMoteCost,
    firstExcDice, secondExcSuccesses, attackerHasThirdExc, excKey, resolvedAmmoItem,
    charmAttackBonus, activatedCharmItems, activatedCharms, isUnexpected,
    finalDamageType, holyUpgraded, axiomaticUpgraded, isMelee, isInstantCharmAttack, strVal,
    targetId, targetKeyId, targetName, targetDodgeDV, targetParryDV, targetBaseDodgeDV, targetBaseParryDV,
    unblockable, undodgeable, targetSoak, targetArmorSoak, targetHardness, attackTargetNumber,
    charmExtraMax, extraActionMoteCost, charmSpeed, baseSpeed, aimBonus, rangeBand, rangePenalty,
    rangeBandLabel, terrainBonus,
  } = ctx;

  const typeSuffix         = finalDamageType === "lethal" ? "L" : finalDamageType === "aggravated" ? "A" : "B";
  const overwhelmingSuffix = mode.tags?.includes("Overwhelming") ? `/${mode.overwhelming ?? 1}` : "";

  return {
    actorId:             actor.id,
    actorName:           actor.name,
    weaponName:          displayName,
    dice:                result.diceDetails,
    pool:                result.pool,
    successes:           displaySuccesses,
    externalPenalty,
    botch:               result.botch,
    stunt:               dialogResult.stunt,
    specialty:           dialogResult.specialty ?? null,
    moteCost:            totalMoteCost,
    moteType:            dialogResult.moteType,
    firstExcDice,
    secondExcSuccesses,
    attackerHasThirdExc,
    attackerExcKey:      excKey,
    weaponDamage:        (resolvedAmmoItem ? (resolvedAmmoItem.system.damageBonus ?? mode.effectiveDamage) : mode.effectiveDamage) + charmAttackBonus.extraDamageDice + (sys.bonuses?.damageBonus ?? 0),
    postSoakDamageDice:  (charmAttackBonus.extraPostSoakDamageDice || 0) +
      activatedCharmItems
        .filter(c => c.system?.postSoakDamageBonus?.enabled)
        .reduce((sum, c) => sum + evalInt(c.system.postSoakDamageBonus.formula, rollData), 0),
    minimumDamage:       getMinimumDamageFromCharms(actor),
    rawDamageBonus:      aggregateRawDamageBonusFromCharms(actor),
    essenceDrain:        getEssenceDrainFromCharms(actor),
    targetWillpowerDrain: getTargetWillpowerDrainFromCharms(actor),
    extraSuccessMultiplier: getExtraSuccessMultiplierFromCharms(actor),
    rawDamageMultiplier:      getRawDamageMultiplierFromCharms(actor),
    postSoakDamageMultiplier: getPostSoakDamageMultiplierFromCharms(actor),
    damageSuccessMultiplier:  getDamageSuccessMultiplierFromCharms(actor),
    ignoreSoak:               getIgnoreSoakFromCharms(actor),
    harmImmaterial:        getHarmImmaterialFromCharms(actor)
      || activatedCharmItems.some(c => c.system?.harmImmaterial === true),
    spiritAggravatedDamage: activatedCharmItems.some(c => c.system?.spiritAggravatedDamage === true),
    guaranteedHit:         activatedCharmItems.some(c => c.system?.guaranteedHit === true),
    upgradeWeaponRange:    hasUpgradeWeaponRangeFromCharms(actor) || null,
    guaranteedKnockback:   (() => {
      const c = activatedCharmItems.find(c => c.system?.guaranteedKnockback?.enabled);
      return c ? { enabled: true, distanceFormula: c.system.guaranteedKnockback.distanceFormula } : null;
    })(),
    automaticKnockdown:    activatedCharmItems.some(c => c.system?.automaticKnockdown === true),
    isUnexpected,
    attackerMovement:      (() => {
      const c = activatedCharmItems.find(c => c.system?.attackerMovement?.enabled);
      return c ? { enabled: true, formula: c.system.attackerMovement.formula } : null;
    })(),
    damageType:          finalDamageType,
    damageTypeLabel:     `${typeSuffix}${overwhelmingSuffix}`,
    // Originating type before the Holy-vs-CoD upgrade, plus a flag the
    // card uses to surface the upgrade. Unset for normal attacks.
    originalDamageType:  (holyUpgraded || axiomaticUpgraded) ? mode.damageType : null,
    holyUpgraded,
    axiomaticUpgraded,
    // Instant-duration charm attacks publish their full damage value —
    // Strength isn't auto-added, same spirit as the accuracy rule above.
    // Longer-duration charms drop a real weapon and get the default
    // melee-adds-Strength behaviour.
    addStrength:         isMelee && !isInstantCharmAttack,
    strengthValue:       strVal,
    overwhelming:        mode.overwhelming ?? 1,
    targetId,
    targetKeyId,
    targetName,
    targetDodgeDV,
    targetParryDV,
    targetBaseDodgeDV,
    targetBaseParryDV,
    unblockable,
    undodgeable,
    targetSoak,
    targetArmorSoak,
    targetHardness,
    targetNumber:    attackTargetNumber,
    soakPiercing:    charmAttackBonus.soakPiercing   || 0,
    ignoresArmor:    charmAttackBonus.ignoresArmor   || false,
    ammoSoakMod:     resolvedAmmoItem?.system?.soakMod ?? "normal",
    // M2c — soakReductionOnHit: aggregate from activated charms, applied to target on hit
    soakReductionOnHit: (() => {
      let bashing = 0, lethal = 0, duration = "untilNextAction";
      for (const c of activatedCharmItems) {
        const sr = c.system?.soakReductionOnHit;
        if (!sr?.enabled) continue;
        bashing  += sr.bashingReduction ?? 0;
        lethal   += sr.lethalReduction  ?? 0;
        if (sr.duration) duration = sr.duration;
      }
      return (bashing || lethal) ? { bashing, lethal, duration } : null;
    })(),
    // M2d — damageDrivenPenalty: captured from activated charms, applied after damage is dealt
    damageDrivenPenalty: (() => {
      const c = activatedCharmItems.find(c => c.system?.damageDrivenPenalty?.enabled);
      if (!c) return null;
      const ddp = c.system.damageDrivenPenalty;
      return { perHL: ddp.perHL ?? 1, scope: ddp.scope ?? "all" };
    })(),
    attackCharms:            activatedCharms.map(c => c.name),
    isCounterattack:         !!options.isCounterattack,
    isHomingReattack:        !!options.isHomingReattack,
    weaponId,
    modeIndex,
    homingAttack:            !options.isHomingReattack && activatedCharmItems.some(c => c.system?.homingAttack === true),
    originalAttackMessageId: options.originalAttackMessageId ?? null,
    defense:             null,
    extraActionsAvailable: charmExtraMax || null,
    extraActionMoteCost:   extraActionMoteCost || null,
    extraActionMoteType:   extraActionMoteCost > 0 ? (dialogResult.moteType ?? "peripheral") : null,
    effectiveSpeed:        charmSpeed !== baseSpeed ? charmSpeed : null,
    aimBonus:              aimBonus || null,
    rangeBand:             rangeBand || null,
    rangePenalty:          charmAttackBonus.ignoreRangeBand ? null : (rangePenalty || null),
    rangeBandLabel,
    terrainAttackerDice:   terrainBonus.attackerDiceBonus  || null,
    terrainDefenderDV:     terrainBonus.defenderDVBonus    || null,
    terrainDefenderSoak:   terrainBonus.defenderSoakBonus  || null,
  };
}
