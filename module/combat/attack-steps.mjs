// module/combat/attack-steps.mjs
// Steps of the attack chain that do not touch a ChatMessage. Both the chat-card handlers
// (module/hooks/chat-cards.mjs) and the ephemeral attack flow call these.
// Moved out of chat-cards.mjs without behaviour change.

import { ex2eWait } from "../apps/ex2e-dialog.mjs";
import { evaluateCharmFormula } from "../documents/item.mjs";
import { relayActorOp } from "./foreign-writes-game.mjs";
import { computeAttackOutcome, computeDamageRollPool, tallyDamageDice, damageTypeLabelFor } from "../rolls/attack-math.mjs";
import { countSuccesses }   from "../rolls/dice-math.mjs";
import { postSoakMoteOffer, splitMoteSpend } from "./post-soak-math.mjs";
import {
  isCharmPassivelyActive,
  aggregateCoDRawDamageReductionFromCharms,
  aggregatePostSoakDamageReductionFromCharms,
  aggregateMinimumDamageReductionFromCharms,
  getPostSoakDamageReductionPerMoteFromCharms,
} from "../rolls/charm-passive-math.mjs";
import {
  isActorSentient,
  computeMoteRecoveryAmount,
  scaleTargetEffectByDamage,
} from "../hooks/_chat-card-helpers.mjs";

// ── Attack-success hook helper ─────────────────────────────────────────────
export function tryFireAttackSuccess(newAttack) {
  if (newAttack.attackSuccessFired) return;
  const outcome = computeAttackOutcome(newAttack);
  if (!outcome.showResolution || !outcome.hit) return;
  newAttack.attackSuccessFired = true;
  Hooks.callAll("exalted2e.attackSuccess", { attackerActorId: newAttack.actorId, attack: newAttack });
}

// ── Per-damage-level targetEffect helper ──────────────────────────────────
export async function applyPerDamageLevelEffects(attack, targetActor, rawDamage) {
  if (!rawDamage || rawDamage <= 0) return;
  const attackerActor = game.actors.get(attack?.actorId);
  if (!attackerActor || !attack?.attackCharms?.length) return;
  for (const name of attack.attackCharms) {
    const charm = attackerActor.items.find(i => i.name === name);
    const te = charm?.system?.targetEffect;
    if (!te?.enabled || !te.perDamageLevel || te.trigger !== "onHit") continue;
    await targetActor.applyCharmTargetEffect(scaleTargetEffectByDamage(te, rawDamage));
  }
}

// ── On-damage-dealt mote recovery helper (Ravening Mouth family) ──────────
export async function applyDamageDealtMoteRecovery(attack, targetActor, rawDamage) {
  if (!rawDamage || rawDamage <= 0) return;
  const attackerActor = game.actors.get(attack?.actorId);
  if (!attackerActor || attackerActor.type !== 'character') return;
  if (!attack?.attackCharms?.length) return;

  const charms = attack.attackCharms
    .map(n => attackerActor.items.find(i => i.name === n))
    .filter(c => c?.system?.moteRecovery?.enabled && c.system.moteRecovery.event === 'onDamageDealt');
  if (!charms.length) return;

  for (const charm of charms) {
    const mr = charm.system.moteRecovery;
    if (mr.sentientOnly && !isActorSentient(targetActor.type, targetActor.system?.npcType)) continue;
    const rollData = attackerActor.getRollData() ?? {};
    const base = evaluateCharmFormula(mr.formula, rollData, 0);
    const capped = computeMoteRecoveryAmount(mr, base, rawDamage);
    if (capped <= 0) continue;
    // The defender's client applies the damage and may not own the attacker: the GM does this write then.
    if (mr.action === 'gainOverdrive') {
      await relayActorOp(attackerActor, "addOverdriveMotes", { amount: capped }, () => attackerActor.addOverdriveMotes(capped));
    } else {
      const pool = mr.action === 'recoverPersonal' ? 'personal' : 'peripheral';
      await relayActorOp(attackerActor, "recoverMotes", { amount: capped, pool }, () => attackerActor.recoverMotes(capped, pool));
    }
  }
}

// ── M2c — On-hit soak reduction (Throat-Baring Hold family) ──────────────────
export async function applyOnHitSoakReduction(newAttack, targetActor) {
  const sr = newAttack.soakReductionOnHit;
  if (!sr || (!sr.bashing && !sr.lethal) || !targetActor) return;
  const outcome = computeAttackOutcome(newAttack);
  if (!outcome.hit) return;
  const changes = [];
  if (sr.bashing) changes.push({ key: "system.bonuses.soakReductionBashing", type: "add", value: String(sr.bashing) });
  if (sr.lethal)  changes.push({ key: "system.bonuses.soakReductionLethal",  type: "add", value: String(sr.lethal)  });
  const { initialRemainingActions } = await import("../helpers/charm-deactivation.mjs");
  const duration = sr.duration ?? "untilNextAction";
  const _ra = initialRemainingActions(duration);
  await targetActor.createEmbeddedDocuments("ActiveEffect", [{
    name:     game.i18n.localize("EX2E.SoakReductionOnHit"),
    img:      "icons/svg/shield.svg",
    disabled: false,
    transfer: false,
    changes,
    flags:    { exalted2e: { soakReductionOnHit: true, charmDuration: duration, ...(_ra !== null ? { remainingActions: _ra } : {}) } }
  }]);
}

// ── M2d — Damage-driven penalty (Joint-Wounding Attack family) ────────────────
export async function applyDamageDrivenPenalty(attack, targetActor, rawDamage) {
  if (!rawDamage || rawDamage <= 0 || !targetActor) return;
  const ddp = attack?.damageDrivenPenalty;
  if (!ddp) return;
  const penalty = Math.max(1, Math.floor(rawDamage * (ddp.perHL ?? 1)));
  const SCOPE_MAP = { physicalAttributes: "physical", mentalAttributes: "mental", all: "all" };
  const penaltyType = SCOPE_MAP[ddp.scope] ?? "all";
  await targetActor.createEmbeddedDocuments("ActiveEffect", [{
    name:     game.i18n.localize("EX2E.DamageDrivenPenalty"),
    img:      "icons/svg/regen.svg",
    disabled: false,
    transfer: false,
    flags:    { exalted2e: { internalPenalty: { type: penaltyType, value: penalty }, charmDuration: "untilNextAction" } }
  }]);
}

// ── Overdrive on-damage-rolled mote recovery (Essence-Gathering Temper family) ──
export async function applyOverdriveDamageRecovery(targetActor, effectivePool) {
  if (!targetActor || targetActor.type !== "character" || effectivePool <= 0) return;

  const charms = (targetActor.items ?? []).filter(c =>
    c.type === "charm"
    && isCharmPassivelyActive(c)
    && c.system?.moteRecovery?.enabled
    && c.system.moteRecovery.event === "onDamageRolled"
    && (c.system.moteRecovery.overdriveDiceMultiplier ?? 0) > 0
  );
  if (!charms.length) return;

  const rollData = targetActor.getRollData?.() ?? {};

  for (const charm of charms) {
    const mr        = charm.system.moteRecovery;
    const totalDice = effectivePool * (mr.overdriveDiceMultiplier ?? 1);
    const roll      = new Roll(`${totalDice}d10`);
    await roll.evaluate();

    if (game.dice3d?.showForRoll) {
      await game.dice3d.showForRoll(roll, game.user, true);
    } else {
      const audio = foundry.audio?.AudioHelper ?? globalThis.AudioHelper;
      audio?.play({ src: CONFIG.sounds.dice, volume: game.settings.get("core", "globalInterfaceVolume") ?? 0.8, autoplay: true, loop: false }, true);
    }

    let successes = countSuccesses(roll.terms[0].results.map(r => r.result));
    if (mr.overdriveStaminaCap) successes = Math.min(successes, rollData.sta ?? 0);

    const motesPerSuccess = (evaluateCharmFormula(mr.formula, rollData, 0) | 0);
    const total = Math.min(successes * motesPerSuccess, mr.maxRecovery ?? 20);
    if (total <= 0) continue;

    const pool = mr.action === "recoverPersonal" ? "personal" : "peripheral";
    await targetActor.recoverMotes(total, pool);
    ui.notifications.info(
      game.i18n.format("EX2E.OverdriveRecoveryMessage", { name: targetActor.name, charm: charm.name, successes, motes: total })
    );
  }
}

// ── Defense step ───────────────────────────────────────────────────────────
/**
 * Resolve the defender's choice of Dodge or Parry. Runs on the client of the person who chose
 * (an owner of the target, or the GM). Opens the Step-2 dialog, activates reflexive charms,
 * spends motes, rolls First Excellency dice, tracks Perfect Defense uses, breaks a mundane
 * weapon, fires the attack-success hook and applies on-hit soak reduction.
 *
 * @param {{ attack: object, defenseType: "dodge"|"parry", targetActor: Actor }} args
 * @returns {Promise<object|null>} the new attack snapshot with `defense` set, or null when the
 *   user cancels the dialog or cannot pay the Excellency motes
 */
export async function runDefenseStep({ attack, defenseType, targetActor }) {
  const baseDV = defenseType === "dodge" ? attack.targetDodgeDV : attack.targetParryDV;

  // If the target has a sustained perfect defense AE active (from a
  // non-instant charm toggled on earlier in the scene), apply it
  // automatically — no Step 2 dialog needed.
  const sustainedPD = targetActor.effects.find(
    e => !e.disabled && e.flags?.exalted2e?.sustainedPerfectDefense
  );
  if (sustainedPD) {
    const pdt = sustainedPD.flags.exalted2e.sustainedPerfectDefense.type;
    const newAttack = {
      ...attack,
      defense:                  { type: defenseType, dv: baseDV },
      defenseCharms:            [sustainedPD.name],
      defenderHasThirdExc:      false,
      defenderExcKey:           "",
      defenderFirstExcDice:     0,
      defenderSecondExcSucc:    0,
      defenderHasCounterattack: false,
      perfectDefenseCharm:      sustainedPD.name,
      perfectDefenseType:       pdt
    };
    tryFireAttackSuccess(newAttack);
    return newAttack;
  }

  // Filter the defender's Reflexive Step-2 Charms and pass them to the
  // dialog. The dialog opens every time the defender picks a defense —
  // it doubles as the confirmation step and renders an empty-state
  // message when no applicable charms exist.
  const allStep2 = targetActor.items.filter(i =>
    i.type === "charm" &&
    i.system.charmType === "reflexive" &&
    (i.system.steps ?? []).includes(2)
  );

  // Determine the ability key relevant to this defense so we can locate
  // matching Excellency charms. Ability-based exalts key excellencies to
  // the ability (dodge / melee / martialArts); Lunars & Alchemicals key
  // them to the attribute (dexterity).
  const tSys        = targetActor.system;
  const isAttrBased = ["lunar", "alchemical"].includes(tSys.exaltType);
  const dex         = tSys.attributes?.dexterity?.value ?? 0;
  const meleeVal    = tSys.abilities?.melee?.value       ?? 0;
  const maVal       = tSys.abilities?.martialArts?.value ?? 0;
  const abilKey     = isAttrBased ? "dexterity"
                    : defenseType === "dodge" ? "dodge"
                    : (maVal > meleeVal ? "martialArts" : "melee");
  const abilVal     = isAttrBased ? 0 : (tSys.abilities?.[abilKey]?.value ?? 0);
  const keyVal      = dex + abilVal;

  // Pull the First/Second Excellency charms keyed to this ability out of
  // the regular list so they render as input sections instead of
  // checkboxes (mirrors the Attack Dialog's pattern).
  const firstExcCharm  = allStep2.find(c => c.system.excellency === "first"  && c.system.ability === abilKey);
  const secondExcCharm = allStep2.find(c => c.system.excellency === "second" && c.system.ability === abilKey);
  const excIds         = new Set([firstExcCharm, secondExcCharm].filter(Boolean).map(c => c.id));

  // Only offer charms keyed to abilities that actually apply to this
  // defense: Dodge charms for Dodge, Melee/Martial Arts for Parry.
  // Lunars & Alchemicals key defensive charms to Dexterity.
  const relevantAbilities = isAttrBased
    ? new Set(["dexterity"])
    : defenseType === "dodge"
      ? new Set(["dodge"])
      : new Set(["melee", "martialArts"]);
  const regularCharms = allStep2.filter(c =>
    !excIds.has(c.id) && (
      relevantAbilities.has(c.system.ability) ||
      c.system.perfectDefenseType === "soak"
    )
  );

  const { Step2DefenseDialog } = await import("../dialogs/step2-defense-dialog.mjs");
  const result = await Step2DefenseDialog.prompt({
    charms:        regularCharms,
    defenseType,
    dv:            baseDV,
    targetName:    attack.targetName,
    excellency:    { first: !!firstExcCharm, second: !!secondExcCharm },
    firstExcMax:   keyVal,
    secondExcMax:  Math.ceil(keyVal / 2),
    firstExcLabel: firstExcCharm
      ? firstExcCharm.name
      : game.i18n.localize("EX2E.FirstExcellency"),
    secondExcLabel: secondExcCharm
      ? secondExcCharm.name
      : game.i18n.localize("EX2E.SecondExcellency")
  });
  if (!result) return null;                          // user cancelled

  const activatedNames = [];
  // Track if the defender activated a Perfect Dodge / Perfect Parry /
  // Perfect Soak. Parry/Dodge trump everything downstream; Soak still
  // allows the attack to land but zeroes out the damage pool.
  let perfectDefenseCharm    = null;
  let perfectDefenseType     = null;
  let mundaneWeaponBreakage  = false;
  const step2Activations = result.charmActivations?.length
    ? result.charmActivations
    : (result.charmIds ?? []).map(id => ({ id, motesOverride: undefined }));
  for (const { id, motesOverride } of step2Activations) {
    const charm = targetActor.items.get(id);
    if (!charm) continue;
    const ok = await charm.activateCharm({
      explicitMotesOverride: motesOverride !== undefined ? motesOverride : null
    });
    if (!ok) continue;
    activatedNames.push(charm.name);
    if (!perfectDefenseCharm) {
      const pdt = charm.system.perfectDefenseType ?? "";
      if (pdt === "soak" || pdt === "parry" || pdt === "dodge") {
        // M62 — maxPerfectUses: block activation if the per-scene use cap is reached.
        const maxUses = charm.system.maxPerfectUses ?? 0;
        if (maxUses > 0) {
          const targetCombatant = game.combat?.combatants?.find(c => c.actorId === targetActor.id);
          const usedSoFar = targetCombatant?.getFlag("exalted2e", "perfectUses")?.[charm.id] ?? 0;
          if (usedSoFar >= maxUses) {
            ui.notifications.warn(game.i18n.format("EX2E.PerfectUsesExhausted", { name: charm.name, max: maxUses }));
          } else {
            if (targetCombatant) {
              const uses = { ...(targetCombatant.getFlag("exalted2e", "perfectUses") ?? {}) };
              uses[charm.id] = usedSoFar + 1;
              await targetCombatant.setFlag("exalted2e", "perfectUses", uses);
            }
            perfectDefenseCharm   = charm.name;
            perfectDefenseType    = pdt;
            mundaneWeaponBreakage = charm.system.mundaneWeaponBreakage ?? false;
          }
        } else {
          perfectDefenseCharm   = charm.name;
          perfectDefenseType    = pdt;
          mundaneWeaponBreakage = charm.system.mundaneWeaponBreakage ?? false;
        }
      }
    }
  }

  // Spend Excellency motes directly. charm.activateCharm() only pays the
  // fixed charm cost; Excellency cost is per die/success, collected from
  // the dialog inputs.
  const firstExcDice  = result.firstExcDice  ?? 0;
  const secondExcSucc = result.secondExcSucc ?? 0;
  const excMoteCost   = firstExcDice + (secondExcSucc * 2);
  if (excMoteCost > 0) {
    const spent = await targetActor.spendMotes(excMoteCost, result.moteType);
    if (!spent) return null;
    if (firstExcCharm  && firstExcDice  > 0) activatedNames.push(firstExcCharm.name);
    if (secondExcCharm && secondExcSucc > 0) activatedNames.push(secondExcCharm.name);
  }

  // First Excellency adds dice to a roll — for a defensive DV, we roll
  // the purchased dice and only the resulting successes (10 = 2, 7-9 = 1)
  // bump the DV. Post the roll so the attacker can see what came up.
  let firstExcSuccesses = 0;
  if (firstExcDice > 0) {
    const excRoll = new Roll(`${firstExcDice}d10`);
    await excRoll.evaluate();
    for (const r of excRoll.terms[0].results) {
      if (r.result === 10)     firstExcSuccesses += 2;
      else if (r.result >= 7)  firstExcSuccesses += 1;
    }
  }

  // Second Excellency adds its successes directly; Third is not applied
  // to DVs here — it's used at Step 5 via the reroll button.
  const dv = baseDV + firstExcSuccesses + secondExcSucc;

  // Record defender-side Step-5 (Third Excellency reroll) eligibility.
  const defenderHasThirdExc = targetActor.items.some(c =>
    c.type === "charm" &&
    c.system.excellency === "third" &&
    c.system.ability === abilKey
  );

  // Record defender-side Step-9 (Counterattack) eligibility.
  const defenderHasCounterattack = targetActor.items.some(c =>
    c.type === "charm" &&
    (c.system.keywords ?? []).includes("Counterattack")
  );

  const newAttack = {
    ...attack,
    defense:                  { type: defenseType, dv },
    defenseCharms:            activatedNames,
    defenderHasThirdExc,
    defenderExcKey:           abilKey,
    defenderFirstExcDice:     firstExcDice,
    defenderSecondExcSucc:    secondExcSucc,
    defenderHasCounterattack,
    perfectDefenseCharm,
    perfectDefenseType,
    mundaneWeaponBreakage
  };

  if (computeAttackOutcome(newAttack).mundaneWeaponBreaks) {
    const parryingWeapon = targetActor.items.find(i =>
      i.type === "weapon" && i.system.equipped && !i.system.isBroken
    );
    if (parryingWeapon) await parryingWeapon.setBroken(true);
  }

  tryFireAttackSuccess(newAttack);
  await applyOnHitSoakReduction(newAttack, targetActor);

  return newAttack;
}

// ── Damage roll step ───────────────────────────────────────────────────────
/** The damage pools for a damage roll. Shared by rollDamageStep and the mote-spend offer. */
function damagePoolsFor({ attack, targetActor, inputs }) {
  const { damagePool, overwhelming, minimumDamage, rawDamageBonus, postSoakDamageMultiplier, ignoreSoak, soak } = inputs;
  const attackerActor = game.actors.get(attack?.actorId);
  const attackerIsCoD = attackerActor?.effects.some(e => !e.disabled && e.flags?.exalted2e?.creatureOfDarkness);
  const applyCoD      = !!(attackerIsCoD && targetActor);
  const codReduction  = applyCoD
    ? aggregateCoDRawDamageReductionFromCharms(targetActor, targetActor.getRollData?.() ?? {})
    : 0;
  const defenderPostSoakReduction  = targetActor ? aggregatePostSoakDamageReductionFromCharms(targetActor) : 0;
  const defenderMinDamageReduction = targetActor ? aggregateMinimumDamageReductionFromCharms(targetActor) : 0;
  return computeDamageRollPool({
    damagePool, rawDamageBonus, applyCoD, codReduction, soak, overwhelming, minimumDamage,
    defenderMinDamageReduction, ignoreSoak, postSoakDamageMultiplier, defenderPostSoakReduction,
  });
}

/**
 * What the defender may spend in motes to cut the post-soak pool, or null when nothing is offered.
 * Same conditions as the card path dialog, minus the permission check (the caller decides who is asked).
 */
export function postSoakOfferFor({ attack, targetActor, inputs }) {
  if (!targetActor) return null;
  const rate = getPostSoakDamageReductionPerMoteFromCharms(targetActor);
  if (!(rate > 0)) return null;
  const pools = damagePoolsFor({ attack, targetActor, inputs });
  if (pools.damagePool <= 0 && inputs.postSoakDice <= 0) return null;
  return postSoakMoteOffer({
    rate, scaledPostSoakPool: pools.scaledPostSoakPool,
    peripheral: targetActor.system?.motes?.peripheral?.value, personal: targetActor.system?.motes?.personal?.value,
  });
}

/**
 * Ask the owner how many motes to spend, then spend them (peripheral first).
 * @returns {Promise<number>} the motes spent, 0 when the dialog is cancelled
 */
export async function askAndSpendPostSoakMotes(targetActor, offer) {
  const { rate, available, damage, maxSpend, periAvail } = offer;
  const spent = await ex2eWait({
    window:  { title: game.i18n.format("EX2E.PostSoakMoteSpendTitle", { name: targetActor.name }) },
    content: `<div>
      <p>${game.i18n.format("EX2E.PostSoakMoteSpendBody", { rate, available, damage })}</p>
      <div class="ex2e-row">
        <label>${game.i18n.localize("EX2E.MotesToSpend")}</label>
        <input class="ex2e-input-xs" type="number" name="motes" value="0" min="0" max="${maxSpend}">
      </div>
    </div>`,
    buttons: [
      { action: "confirm", label: game.i18n.localize("EX2E.Confirm"), default: true,
        callback: (_ev, _btn, dialog) => {
          const v = parseInt(dialog.element.querySelector("input[name=motes]")?.value ?? "0", 10);
          return Math.max(0, Math.min(isNaN(v) ? 0 : v, maxSpend));
        }
      },
      { action: "cancel", label: game.i18n.localize("EX2E.Cancel") }
    ],
    rejectClose: false
  });
  if (!(spent > 0)) return 0;
  const split = splitMoteSpend(spent, periAvail);
  if (split.peripheral > 0) await targetActor.spendMotes(split.peripheral, "peripheral");
  if (split.personal > 0)   await targetActor.spendMotes(split.personal, "personal");
  return spent;
}

/**
 * Roll damage for a hit. Applies Spirit-Cutting, Creature of Darkness and defender post-soak
 * reductions, offers the defender's per-mote reduction (a dialog on this client when the user
 * owns the target or is the GM), rolls the pool, plays the dice, and tallies successes.
 * Does NOT apply damage and does NOT touch any ChatMessage.
 *
 * @param {object} p
 * @param {object} p.attack         the attack snapshot (read only here)
 * @param {Actor|null} p.targetActor
 * @param {object} p.inputs         values the card carries: damagePool, damageType, overwhelming,
 *   postSoakDice, minimumDamage, rawDamageBonus, postSoakDamageMultiplier, damageSuccessMultiplier,
 *   ignoreSoak, spiritAggravatedDamage, soak, targetId
 * @param {boolean} p.autoApply     the autoApplyDamage setting; sets showApplyBtn
 * @returns {Promise<null | { damageResult: object, rawDamage: number, effectivePool: number, effectiveDamageType: string }>}
 *   null when there is nothing to roll (pool and post-soak dice are both 0 or less)
 */
export async function rollDamageStep({ attack, targetActor, inputs, autoApply }) {
  let { damagePool } = inputs;
  const { damageType, overwhelming, postSoakDice, minimumDamage, rawDamageBonus,
          postSoakDamageMultiplier, damageSuccessMultiplier, ignoreSoak,
          spiritAggravatedDamage, soak, targetId } = inputs;

  // Spirit-Cutting Attack pattern: upgrade to Aggravated when target is a spirit.
  const SPIRIT_NPC_TYPES = new Set(["spirit", "demon"]);
  const targetIsSpirit = targetActor?.type === "npc"
    && SPIRIT_NPC_TYPES.has(targetActor.system?.npcType ?? "");
  const effectiveDamageType = (spiritAggravatedDamage && targetIsSpirit) ? "aggravated" : damageType;

  const pools = damagePoolsFor({ attack, targetActor, inputs });
  damagePool = pools.damagePool;
  const scaledPostSoakPool = pools.scaledPostSoakPool;

  if (damagePool <= 0 && postSoakDice <= 0) return null;

  // postSoakDamageReductionPerMote: defender spends motes to reduce post-soak pool.
  // Rate = damage reduction per mote spent (additive across all passively-active charms).
  // The ephemeral flow asks the defender first and passes the amount in as inputs.postSoakMotesSpent
  // (already spent), so this dialog is skipped. Without it the card path runs as before.
  let perMoteReduction = 0;
  const perMoteRate = targetActor ? getPostSoakDamageReductionPerMoteFromCharms(targetActor) : 0;
  if (inputs.postSoakMotesSpent !== undefined) {
    perMoteReduction = (Number(inputs.postSoakMotesSpent) || 0) * perMoteRate;
  } else if (perMoteRate > 0 && scaledPostSoakPool > 0
      && (game.user.isGM || targetActor.testUserPermission(game.user, "OWNER"))) {
    const offer = postSoakMoteOffer({
      rate: perMoteRate, scaledPostSoakPool,
      peripheral: targetActor.system?.motes?.peripheral?.value, personal: targetActor.system?.motes?.personal?.value,
    });
    if (offer) perMoteReduction = (await askAndSpendPostSoakMotes(targetActor, offer)) * perMoteRate;
  }

  const effectivePool = Math.max(0, scaledPostSoakPool - perMoteReduction) + postSoakDice;
  const formula = `${effectivePool}d10`;
  const roll    = new Roll(formula);
  await roll.evaluate();

  // Fire the standard dice-roll feedback: Dice So Nice 3D animation
  // when the module is installed, and the vanilla dice sound otherwise
  // (DSN suppresses the sound automatically). Without this the damage
  // roll feels silent because the result is spliced into an existing
  // chat card rather than posted as its own roll message.
  if (game.dice3d?.showForRoll) {
    await game.dice3d.showForRoll(roll, game.user, true);
  } else {
    const audio = foundry.audio?.AudioHelper ?? globalThis.AudioHelper;
    audio?.play({
      src:      CONFIG.sounds.dice,
      volume:   game.settings.get("core", "globalInterfaceVolume") ?? 0.8,
      autoplay: true,
      loop:     false
    }, true);
  }

  const dice = roll.terms[0].results.map(r => r.result);
  const { rawDamage, diceDetails } = tallyDamageDice(dice, damageSuccessMultiplier);

  const damageTypeLabel = damageTypeLabelFor(effectiveDamageType);

  const showApplyBtn = rawDamage > 0 && !!targetId && !autoApply;
  // Store the damage result in the attack snapshot so re-renders from
  // renderAttackCardContent (e.g. knockback _persistAndRerender) preserve it.
  const damageResult = {
    diceDetails, rawDamage, effectivePool,
    damagePool, soak, postSoakDice, minimumDamage,
    damageTypeLabel, damageType: effectiveDamageType, targetId,
    showApplyBtn,
  };
  return { damageResult, rawDamage, effectivePool, effectiveDamageType };
}

/**
 * Apply rolled damage to the target and run the on-damage effects, in the same order the chat
 * card always used. Does not touch a ChatMessage and does not run knockback.
 * @param {{ attack: object, targetActor: Actor, rawDamage: number, damageType: string, effectivePool: number }} args
 */
export async function applyDamageStep({ attack, targetActor, rawDamage, damageType, effectivePool }) {
  await targetActor.applyDamage(rawDamage, damageType);
  await applyPerDamageLevelEffects(attack, targetActor, rawDamage);
  await applyDamageDrivenPenalty(attack, targetActor, rawDamage);
  await applyDamageDealtMoteRecovery(attack, targetActor, rawDamage);
  await applyOverdriveDamageRecovery(targetActor, effectivePool);
}
