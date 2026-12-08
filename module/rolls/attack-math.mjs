/**
 * Attack dice-pool assembly.
 *
 * Regular weapon: basePool = attrVal + abilVal + accuracy.
 *
 * Instant-charm attack: basePool = accuracy only. Canon charm descriptions
 * quote the WHOLE pool (not a modifier), so adding Dex + Ability on top
 * would double-count. Damage for instant-charm weapons is likewise the full
 * pre-threshold amount (Strength NOT auto-added) — that branch lives at the
 * weapon-damage read site, not here.
 *
 * Final pool = basePool + woundPenalty - flurryPenalty - internalPenalty + aimBonus,
 * floored at 0. woundPenalty is typically negative or zero from the actor's
 * derived `health.woundPenalty`.
 *
 * @param {object} args
 * @param {number} [args.attrVal=0] - Dexterity (or Strength for clinch)
 * @param {number} [args.abilVal=0] - Ability value (Melee / MA / Thrown / etc.)
 * @param {number} [args.accuracy=0] - Weapon/charm effective accuracy
 * @param {boolean} [args.isInstantCharm=false] - True if weapon is a transient instant-duration charm
 * @param {number} [args.woundPenalty=0] - Typically ≤ 0
 * @param {number} [args.flurryPenalty=0] - Dice penalty from declared flurry
 * @param {number} [args.internalPenalty=0] - Internal penalty (e.g., aborted-aim)
 * @param {number} [args.aimBonus=0] - Ticks-since-aim, cap +3 (from computeAimBonus)
 * @returns {number} Non-negative dice pool
 */
export function computeAttackPool({
  attrVal = 0, abilVal = 0, accuracy = 0,
  isInstantCharm = false,
  woundPenalty = 0, flurryPenalty = 0, internalPenalty = 0, aimBonus = 0,
  rangePenalty = 0
} = {}) {
  const basePool = isInstantCharm ? accuracy : (attrVal + abilVal + accuracy);
  return Math.max(0, basePool + woundPenalty - flurryPenalty - internalPenalty + aimBonus - rangePenalty);
}

/**
 * Aim bonus = elapsed ticks since aim started, capped at +3.
 *
 * Reads from the new multi-tick container shape: a `multiTickAction`
 * flag with `actionKey: "aim"` and `state.targetActorId`. Returns 0
 * when the flag is missing, has a different actionKey, or targets a
 * different actor than the current attack.
 *
 * @param {object} args
 * @param {object | null} args.multiTickAction - `flags.exalted2e.multiTickAction` from the attacker's combatant
 * @param {string | null} args.targetActorId   - The current attack's target actor id
 * @param {number} [args.currentTick=0]        - `game.combat.currentTick`
 * @returns {number} Bonus dice in [0, 3]
 */
export function computeAimBonus({ multiTickAction, targetActorId, currentTick = 0 } = {}) {
  if (!multiTickAction)                                   return 0;
  if (multiTickAction.actionKey !== "aim")                return 0;
  if (multiTickAction.state?.targetActorId !== targetActorId) return 0;
  const elapsed = Math.max(0, (currentTick ?? 0) - (multiTickAction.startTick ?? 0));
  return Math.min(3, elapsed);
}

/**
 * Holy-vs-CoD damage-type upgrade.
 *
 * A charm activated for this attack carrying the Holy keyword upgrades
 * damage to aggravated against a target flagged as a Creature of Darkness —
 * bashing and lethal alike. Weapons never carry Holy in 2e; only Charms do.
 *
 * Aggravated also bypasses Hardness — that's the caller's responsibility to
 * honor; this helper just reports whether the upgrade fires.
 *
 * @param {object} args
 * @param {boolean} args.isHolyAttack - Any activated charm carried the Holy keyword
 * @param {boolean} args.targetIsCoD  - Target has an enabled CoD-flagged ActiveEffect
 * @param {"bashing"|"lethal"|"aggravated"} args.baseDamageType - Weapon/mode base damage type
 * @returns {{finalDamageType: string, holyUpgraded: boolean}}
 */
export function computeHolyUpgrade({ isHolyAttack, targetIsCoD, baseDamageType }) {
  if (isHolyAttack && targetIsCoD) {
    return { finalDamageType: "aggravated", holyUpgraded: true };
  }
  return { finalDamageType: baseDamageType, holyUpgraded: false };
}

/**
 * Axiomatic-vs-Creature-of-the-Void damage-type upgrade.
 *
 * Mirrors computeHolyUpgrade: Axiomatic charms deal aggravated damage to
 * targets flagged as Creatures of the Void.
 *
 * @param {object} args
 * @param {boolean} args.isAxiomaticAttack - Any activated charm carried the Axiomatic keyword
 * @param {boolean} args.targetIsVoid  - Target has an enabled creatureOfVoid-flagged ActiveEffect
 * @param {"bashing"|"lethal"|"aggravated"} args.baseDamageType
 * @returns {{finalDamageType: string, axiomaticUpgraded: boolean}}
 */
export function computeAxiomaticUpgrade({ isAxiomaticAttack, targetIsVoid, baseDamageType }) {
  if (isAxiomaticAttack && targetIsVoid) {
    return { finalDamageType: "aggravated", axiomaticUpgraded: true };
  }
  return { finalDamageType: baseDamageType, axiomaticUpgraded: false };
}

/**
 * Compute the full template data object for the attack-result chat card.
 *
 * When `attack.defense` is NOT present (defense-pending state), returns
 * `{ ...attack, defenseChosen: false }` — the pre-defense card shape.
 *
 * When `attack.defense` IS present, computes:
 *   - threshold, hit, perfectDefense, targetDV, rawDamagePool
 *   - hardnessStops
 *   - defenseLabelKey ("EX2E.DodgeDV" / "EX2E.ParryDV" / "EX2E.TargetDV")
 *   - showAttackerReroll / showDefenderReroll / showResolution (steps 4/5)
 *   - showCounterattack / showRollDamage (step 9)
 *
 * Perfect dodge / parry charms short-circuit hit to false and skip every
 * downstream step (reroll, counterattack, damage).
 *
 * @param {object} attack - Attack snapshot stored in flags.exalted2e.attack
 * @returns {object} Template data
 */
export function computeAttackOutcome(attack) {
  const data = { ...attack, defenseChosen: !!attack.defense };
  const armorSoak     = attack.targetArmorSoak ?? 0;
  const armorComponent = attack.ignoresArmor ? armorSoak : 0;
  let effectiveSoak = (attack.targetSoak ?? 0) - armorComponent - (attack.soakPiercing ?? 0);
  // M71 — Ammo soak modifiers (only when armor is not already fully ignored by a charm).
  if (!attack.ignoresArmor) {
    if (attack.ammoSoakMod === "doubled") {
      effectiveSoak += armorSoak;          // armor contribution counts twice (Frog Crotch)
    } else if (attack.ammoSoakMod === "halved") {
      effectiveSoak -= Math.ceil(armorSoak / 2); // armor halved rounded down = subtract ceil (Target)
    }
  }
  data.effectiveTargetSoak = Math.max(0, effectiveSoak);
  if (!attack.defense) return data;

  const perfectSoak    = !!attack.perfectDefenseCharm && attack.perfectDefenseType === "soak";
  const perfectDefense = !!attack.perfectDefenseCharm && !perfectSoak;
  const threshold = Math.max(0, attack.successes - attack.defense.dv);
  const hit       = !perfectDefense && (threshold > 0 || !!attack.guaranteedHit);
  data.threshold      = threshold;
  data.hit            = hit;
  data.perfectDefense = perfectDefense;
  data.perfectSoak    = perfectSoak;
  data.targetDV       = attack.defense.dv;
  const extraMult = attack.extraSuccessMultiplier ?? 1;
  data.rawDamagePool  = (hit && !perfectSoak)
    ? Math.floor(threshold * extraMult) + attack.weaponDamage + (attack.addStrength ? attack.strengthValue : 0)
    : 0;
  if ((attack.rawDamageMultiplier ?? 1) > 1) {
    data.rawDamagePool = Math.floor(data.rawDamagePool * attack.rawDamageMultiplier);
  }
  if (!hit && perfectDefense && (attack.mundaneWeaponBreakage ?? false)) {
    const basePool = Math.floor(threshold * extraMult) + attack.weaponDamage
      + (attack.addStrength ? attack.strengthValue : 0) + (attack.rawDamageBonus ?? 0);
    const wouldBePool = (attack.rawDamageMultiplier ?? 1) > 1
      ? Math.floor(basePool * attack.rawDamageMultiplier)
      : basePool;
    data.mundaneWeaponBreaks = wouldBePool > 25;
  } else {
    data.mundaneWeaponBreaks = false;
  }
  // Raw damage must be higher than Hardness to cause any damage.
  const targetHardness = attack.targetHardness ?? 0;
  data.hardnessStops = hit && !perfectSoak && targetHardness > 0 && data.rawDamagePool <= targetHardness;
  data.defenseLabelKey = {
    dodge:  "EX2E.DodgeDV",
    parry:  "EX2E.ParryDV",
    manual: "EX2E.TargetDV"
  }[attack.defense.type] ?? "EX2E.TargetDV";

  // Step 4 / 5 gating (Third Excellency reroll)
  const attackerEligible = !perfectDefense
    && !!attack.attackerHasThirdExc
    && (attack.firstExcDice       ?? 0) === 0
    && (attack.secondExcSuccesses ?? 0) === 0;
  const defenderEligible = !perfectDefense
    && !!attack.defenderHasThirdExc
    && (attack.defenderFirstExcDice ?? 0) === 0
    && (attack.defenderSecondExcSucc ?? 0) === 0;

  const step4Complete = !attackerEligible
    || !!attack.thirdExcUsedByAttacker
    || !!attack.step4Passed;
  const step5Complete = step4Complete && (
    !defenderEligible
    || !!attack.thirdExcUsedByDefender
    || !!attack.step5Passed
  );

  data.showAttackerReroll = !step4Complete;
  data.showDefenderReroll = step4Complete && !step5Complete;
  data.showResolution     = step4Complete && step5Complete;

  // Step 9 counterattack
  const step9Applicable = step5Complete
    && !perfectDefense
    && (data.hit ?? false)
    && !data.hardnessStops
    && !attack.isCounterattack
    && !!attack.defenderHasCounterattack;
  const step9Complete = !step9Applicable
    || !!attack.counterattackTriggered
    || !!attack.step9Passed;
  data.showCounterattack  = step9Applicable && !step9Complete;
  data.showRollDamage     = (data.hit ?? false) && !data.hardnessStops && !data.perfectSoak && step9Complete;
  // M70 — Homing re-attack button: show on a miss when the original attack had homingAttack
  data.showHomingReattack = data.showResolution
    && !(data.hit ?? false)
    && !perfectDefense
    && !!attack.homingAttack
    && !attack.homingReattackFired;

  return data;
}

// ── Damage roll math (from the card's Roll Damage button) ───────────────────

/**
 * The pool the damage roll uses, before the defender's per-mote reduction and before
 * post-soak dice. Mirrors the .btn-roll-damage handler exactly.
 * @param {object} p
 * @param {number} p.damagePool                 pre-soak pool from the card
 * @param {number} [p.rawDamageBonus=0]         added before soak
 * @param {boolean} [p.applyCoD=false]          attacker is a Creature of Darkness and a target exists
 * @param {number} [p.codReduction=0]           defender charm reduction (used only when applyCoD)
 * @param {number} [p.soak=0]
 * @param {number} [p.overwhelming=0]
 * @param {number} [p.minimumDamage=0]
 * @param {number} [p.defenderMinDamageReduction=0]
 * @param {boolean} [p.ignoreSoak=false]
 * @param {number} [p.postSoakDamageMultiplier=1]
 * @param {number} [p.defenderPostSoakReduction=0]
 * @returns {{ damagePool: number, scaledPostSoakPool: number }}
 */
export function computeDamageRollPool({
  damagePool, rawDamageBonus = 0, applyCoD = false, codReduction = 0, soak = 0,
  overwhelming = 0, minimumDamage = 0, defenderMinDamageReduction = 0, ignoreSoak = false,
  postSoakDamageMultiplier = 1, defenderPostSoakReduction = 0,
}) {
  let pool = damagePool + rawDamageBonus;
  if (applyCoD) pool = Math.max(0, pool - codReduction);
  const effectiveMinimumDamage = Math.max(0, minimumDamage - defenderMinDamageReduction);
  const postSoakPool = ignoreSoak
    ? Math.max(pool, overwhelming, effectiveMinimumDamage)
    : Math.max(pool - soak, overwhelming, effectiveMinimumDamage);
  const scaledPostSoakPool = Math.max(0, Math.floor(postSoakPool * postSoakDamageMultiplier) - defenderPostSoakReduction);
  return { damagePool: pool, scaledPostSoakPool };
}

/**
 * Count damage successes (10 = 2, 7-9 = 1, each times the multiplier) and tag each die.
 * @param {number[]} dice
 * @param {number} [damageSuccessMultiplier=1]
 * @returns {{ rawDamage: number, diceDetails: {face:number, succs:number, cls:string}[] }}
 */
export function tallyDamageDice(dice, damageSuccessMultiplier = 1) {
  let rawDamage = 0;
  const diceDetails = [];
  for (const face of dice) {
    let succs = 0;
    let cls   = "";
    if (face === 10)       { succs = 2 * damageSuccessMultiplier; cls = "double-success"; rawDamage += succs; }
    else if (face >= 7)    { succs = 1 * damageSuccessMultiplier; cls = "success";        rawDamage += succs; }
    else if (face === 1)   { cls = "one"; }
    else                   { cls = "miss"; }
    diceDetails.push({ face, succs, cls });
  }
  return { rawDamage, diceDetails };
}

/** One-letter damage type label: L, A or B. */
export function damageTypeLabelFor(damageType) {
  return damageType === "lethal" ? "L" : damageType === "aggravated" ? "A" : "B";
}
