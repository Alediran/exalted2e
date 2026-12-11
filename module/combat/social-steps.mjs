// module/combat/social-steps.mjs
// The work of the social attack card buttons (Step 2, Resist, Accept, Reverse), without any ChatMessage.
// Both the chat-card handlers (module/hooks/chat-cards.mjs) and the ephemeral social steps call these.
// Moved out of chat-cards.mjs without behavior change; message.update(...) became a returned value.
// Foundry-bound modules load lazily (dynamic import) so this file loads under Vitest; tests pass `deps`.

import { resolveStep2, computeMdvExcellencyCaps } from "../rolls/social-attack-math.mjs";
import { applyRefundMath, applyRefusalMath } from "../rolls/motivation-break-math.mjs";
import {
  computeExcellencyKey,
  computeStep2MoteCost,
  buildStep2AutoResolution,
} from "../hooks/_chat-card-helpers.mjs";

const _lazy = {
  dialog: async () => {
    const { Step2SocialDefenseDialog } = await import("../dialogs/step2-social-defense-dialog.mjs");
    return d => Step2SocialDefenseDialog.prompt(d);
  },
  applySocialInfluenceEffects: async () => (await import("../ui/social-influence-effects.mjs")).applySocialInfluenceEffects,
  clearSocialInfluenceEffects: async () => (await import("../ui/social-influence-effects.mjs")).clearSocialInfluenceEffects,
  hasShapingImmunityFromCharms: async () => (await import("../rolls/charm-passive-math.mjs")).hasShapingImmunityFromCharms,
  hasLimitBreakInfluenceImmunityFromCharms: async () => (await import("../rolls/charm-passive-math.mjs")).hasLimitBreakInfluenceImmunityFromCharms,
  getIntimacyProtectionFromCharms: async () => (await import("../rolls/charm-passive-math.mjs")).getIntimacyProtectionFromCharms,
  roll: async () => {
    const { ExaltedRoll } = await import("../rolls/exalted-roll.mjs");
    return async ({ defender, pool, diff }) => {
      const roll = new ExaltedRoll({ pool, flavor: game.i18n.format("EX2E.IllusionDisbelieveRoll", { name: defender.name, diff }) });
      const result = await roll.evaluate();
      await result.present({ actor: defender, speaker: ChatMessage.getSpeaker({ actor: defender }) });
      return result.successes ?? 0;
    };
  },
  postNotice: async () => (await import("../helpers/notice-cards.mjs")).postNotice,
  EX2E: async () => (await import("../config.mjs")).EX2E,
};

/** Returns deps[name], or the lazily imported default. */
async function _dep(deps, name) {
  return deps?.[name] ?? await _lazy[name]();
}

const _nullResolution = (outcome, extra = {}) => ({
  outcome,
  wpSpentByDefender:            0,
  erodedIntimacyId:             null,
  erodedIntimacyStrengthBefore: null,
  erodedIntimacyStrengthAfter:  null,
  erodedIntimacyName:           null,
  ...extra,
});

const _narrationResolution = () => _nullResolution("accepted-narration", {
  ablationDamageBefore:   null,
  ablationDamageAfter:    null,
  intimacyDeletedOnErode: false,
  intimacySnapshot:       null,
});

/**
 * Open the Step 2 dialog and apply the defender's choices (charm activations, Excellency mote spend,
 * perfect-defense / motes-resist keyword detection). Returns null when the dialog is closed or the
 * defender cannot pay the motes.
 * @returns {Promise<{ dialogResult, resolved, activatedCharmIds, defenderMoteSpend, resolution }|null>}
 */
export async function performSocialStep2({ record, defender }, deps = {}) {
  // Collect candidate charms: defender's Reflexive Step-2 charms whose
  // ability is one of the social-defense kit OR carry a Step-2 social
  // keyword. Heuristic — refines in 3c when keywords drive attacker
  // tagging.
  const SOCIAL_DEFENSE_ABILITIES = new Set([
    "integrity", "presence", "performance", "investigation", "bureaucracy"
  ]);
  const STEP2_KEYWORDS = new Set([
    "Perfect Mental Defense", "Resist Unnatural Mental Influence"
  ]);
  const candidates = defender.items.filter(i => {
    if (i.type !== "charm") return false;
    if (i.system?.charmType !== "reflexive") return false;
    if (!(i.system?.steps ?? []).includes(2)) return false;
    const ability = i.system?.ability ?? "";
    if (SOCIAL_DEFENSE_ABILITIES.has(ability)) return true;
    const kws = i.system?.keywords ?? [];
    return kws.some(k => STEP2_KEYWORDS.has(k));
  });

  // Excellency wiring: same pattern as the attacker AttackDialog.
  const exaltType = defender.system?.exaltType ?? "";
  const excKey    = computeExcellencyKey(exaltType, record.intent);
  const allCharms = defender.items.filter(i => i.type === "charm");
  const firstExc    = allCharms.find(c => c.system.excellency === "first"  && c.system.ability === excKey);
  const secondExc   = allCharms.find(c => c.system.excellency === "second" && c.system.ability === excKey);

  const { firstExcMax, secondExcMax } = computeMdvExcellencyCaps(record.intent, defender);

  const dialog = await _dep(deps, "dialog");
  const dialogResult = await dialog({
    charms:            candidates,
    intent:            record.intent,
    defenderMDV:       record.preStep2EffectiveMDV ?? 0,
    attackerSuccesses: record.rollSuccesses ?? 0,
    targetName:        defender.name,
    excellency:        { first: !!firstExc, second: !!secondExc },
    firstExcMax,
    secondExcMax,
    firstExcLabel:     firstExc?.name  ?? game.i18n.localize("EX2E.FirstExcellency"),
    secondExcLabel:    secondExc?.name ?? game.i18n.localize("EX2E.SecondExcellency")
  });
  if (!dialogResult) return null;       // cancelled — card stays in step2-pending

  // Activate each selected charm via the standard activation pipeline —
  // each charm posts its own card with its own Reverse button.
  const activatedKeywords = new Set();
  const activatedCharmIds = [];
  for (const charmId of dialogResult.charmIds) {
    const charm = defender.items.get(charmId);
    if (!charm) continue;
    await charm.activateCharm({ skipXpConfirm: true, via: "step2-social" });
    activatedCharmIds.push(charmId);
    for (const kw of (charm.system?.keywords ?? [])) {
      activatedKeywords.add(kw);
    }
    // M — perfectDefenseType "mental" maps to the Perfect Mental Defense keyword path.
    if (charm.system?.perfectDefenseType === "mental") {
      activatedKeywords.add("Perfect Mental Defense");
    }
  }
  // M52 — Shaping immunity: attacks flagged isShaping auto-fail against a defender with this passive.
  if (record.isShaping && (await _dep(deps, "hasShapingImmunityFromCharms"))(defender)) {
    activatedKeywords.add("Perfect Mental Defense");
  }
  // M55 — Limit Break influence immunity: defender in Limit Break auto-refuses all influence.
  if ((await _dep(deps, "hasLimitBreakInfluenceImmunityFromCharms"))(defender) && (defender.system?.limit?.value ?? 0) >= 10) {
    activatedKeywords.add("Perfect Mental Defense");
  }
  // M63 — Intimacy protection: attacks targeting a protected intimacy auto-fail.
  if (record.targetedIntimacyId) {
    const targetedIntimacy = defender.items.get(record.targetedIntimacyId);
    if (targetedIntimacy) {
      const protections = (await _dep(deps, "getIntimacyProtectionFromCharms"))(defender);
      const intimacyName = (targetedIntimacy.name ?? "").toLowerCase();
      const intimacyType = targetedIntimacy.system?.type ?? "";
      const isProtected = protections.some(p => {
        if (!p.description) return false;
        if (!intimacyName.includes(p.description.toLowerCase())) return false;
        return !p.type || p.type === intimacyType;
      });
      if (isProtected) activatedKeywords.add("Perfect Mental Defense");
    }
  }

  // Spend defender Excellency motes. firstExcDice = 1m each, secondExcSucc
  // = 2m each. Use defender.spendMotes for the per-pool breakdown so the
  // Reverse handler can refund accurately.
  const totalMoteCost = computeStep2MoteCost(dialogResult.firstExcDice, dialogResult.secondExcSucc);
  let defenderMoteSpend = null;
  if (totalMoteCost > 0) {
    defenderMoteSpend = await defender.spendMotes(totalMoteCost, dialogResult.moteType);
    // spendMotes emits EX2E.NotEnoughMotes itself on failure; just bail.
    if (!defenderMoteSpend) return null;
  }

  // Resolve the Step-2 outcome.
  const resolved = resolveStep2({
    rollSuccesses:           record.rollSuccesses,
    baseMDV:                 record.baseMDV,
    stackingMod:             record.stackingMod,
    mdvShiftFromApp:         record.mdvShiftFromApp,
    halveMDV:                record.halveMDV ?? false,
    isUnnatural:             record.unnaturalInfluence,
    autoFailedByNaturalCap:  record.autoFailedByNaturalCap,
    firstExcDice:            dialogResult.firstExcDice  ?? 0,
    secondExcSucc:           dialogResult.secondExcSucc ?? 0,
    activatedKeywords,
    umiCostSum:              record.umiCostSum ?? 0
  });

  return {
    dialogResult,
    resolved,
    activatedCharmIds,
    defenderMoteSpend,
    resolution: buildStep2AutoResolution(resolved),
  };
}

/**
 * Spend Willpower to resist. Returns { failed: "insufficient-willpower" } (and writes nothing) when
 * the defender cannot pay, else { resolution }.
 */
export async function performSocialResist({ record, defender }, deps = {}) {
  const wp = record.wpToResist;
  const current = defender.system?.willpower?.value ?? 0;
  if (current < wp) return { failed: "insufficient-willpower" };

  await defender.update({ "system.willpower.value": current - wp });
  const resolution = _nullResolution("resisted", { wpSpentByDefender: wp });

  // Limit accrual: only for splats that use the classic Limit mechanic.
  // Other anti-virtue tracks (Resonance/Torment/Clarity) accrue from
  // their own splat-specific triggers, NOT from resisting unnatural
  // influence. Mortals have no Limit field worth ticking. The wp > 0
  // gate is intentional — a future motes-resist charm path (e.g.,
  // Solar Integrity-Protecting Prana) will set wp = 0 and skip this
  // block automatically, with no Limit accrued.
  if (record.unnaturalInfluence && wp > 0 && defender.type === "character") {
    const EX2E = await _dep(deps, "EX2E");
    if (EX2E.LIMIT_ACCRUAL_SPLATS.includes(defender.system.exaltType)) {
      const sceneFlags    = defender.flags?.exalted2e?.socialScene ?? {};
      const attackerEntry = sceneFlags[record.attackerId] ?? {};
      if (!attackerEntry.unnaturalLimitGranted) {
        const currentLimit = defender.system.limit ?? 0;
        await defender.update({
          "system.limit": Math.min(10, currentLimit + 1),
          [`flags.exalted2e.socialScene.${record.attackerId}.unnaturalLimitGranted`]: true
        });
        ui.notifications.info(
          game.i18n.format("EX2E.LimitAccruedFromUnnatural", { actor: defender.name })
        );
      }
    }
  }

  // Natural-influence WP drain counter: tracks cumulative WP this
  // attacker has drained from this defender via NON-charm social
  // attacks this scene. Once it reaches 2, future natural attacks
  // auto-fail at resolution (handled in rollSocialAttack).
  if (!record.unnaturalInfluence && wp > 0) {
    const sceneFlags = defender.flags?.exalted2e?.socialScene ?? {};
    const entry      = sceneFlags[record.attackerId] ?? {};
    const drained    = (entry.wpDrainedNatural ?? 0) + wp;
    await defender.update({
      [`flags.exalted2e.socialScene.${record.attackerId}.wpDrainedNatural`]: drained
    });
  }

  return { resolution };
}

/** Accept: erosion or ablation, then influence effects. */
export async function performSocialAccept({ record, defender }, deps = {}) {
  const applySocialInfluenceEffects = await _dep(deps, "applySocialInfluenceEffects");
  const applyEffects = () => applySocialInfluenceEffects(defender, {
    attackerId:      record.attackerId,
    sourceByKeyword: record.attackerSourceByKeyword ?? {},
    keywords:        record.attackerCharmKeywords  ?? []
  });

  if (record.intent === "erode" && record.targetedIntimacyId) {
    const intimacy  = defender.items.get(record.targetedIntimacyId);
    const conviction = defender.system?.virtues?.conviction?.value ?? 1;

    if (!intimacy) {
      // Targeted intimacy no longer exists — treat as narration.
      const appliedInfluenceEffectIds = await applyEffects();
      return { resolution: _narrationResolution(), appliedInfluenceEffectIds };
    }

    const useIntensity = game.settings.get("exalted2e", "useIntimacyIntensity");
    const currentDmg   = intimacy.system.ablationDamage ?? 0;
    const newDamage    = currentDmg + 1;
    let outcome        = "accepted-eroded";
    let deleted        = false;
    let snapshot       = null;
    let strengthBefore = useIntensity ? intimacy.system.intensity : (intimacy.system.strength ?? 0);
    let strengthAfter  = strengthBefore;

    if (newDamage < conviction) {
      // Boxes not yet full — just increment.
      await intimacy.update({ "system.ablationDamage": newDamage });
      outcome = "accepted-ablation";
    } else {
      // Full — weaken or remove.
      snapshot = intimacy.toObject();
      if (useIntensity) {
        const order = ["minor", "major", "defining"];
        const idx   = order.indexOf(intimacy.system.intensity);
        if (idx <= 0) {
          await intimacy.delete();
          deleted       = true;
          strengthAfter = null;
        } else {
          strengthAfter = order[idx - 1];
          await intimacy.update({ "system.intensity": strengthAfter, "system.ablationDamage": 0 });
        }
      } else {
        const str = intimacy.system.strength ?? 1;
        if (str <= 1) {
          await intimacy.delete();
          deleted       = true;
          strengthAfter = null;
        } else {
          strengthAfter = str - 1;
          await intimacy.update({ "system.strength": strengthAfter, "system.ablationDamage": 0 });
        }
      }
    }

    const appliedInfluenceEffectIds = await applyEffects();
    return {
      resolution: {
        outcome,
        wpSpentByDefender:            0,
        erodedIntimacyId:             intimacy.id,
        erodedIntimacyStrengthBefore: strengthBefore,
        erodedIntimacyStrengthAfter:  strengthAfter,
        erodedIntimacyName:           intimacy.name,
        ablationDamageBefore:         currentDmg,
        ablationDamageAfter:          deleted ? null : newDamage < conviction ? newDamage : 0,
        intimacyDeletedOnErode:       deleted,
        intimacySnapshot:             deleted ? snapshot : null
      },
      appliedInfluenceEffectIds
    };
  }

  // Non-erode intent, or erode with no targeted intimacy.
  const appliedInfluenceEffectIds = await applyEffects();
  return { resolution: _narrationResolution(), appliedInfluenceEffectIds };
}

/**
 * Refuse a Motivation Break: the defender spends 1 permanent Willpower. Returns null when the defender has none
 * (the caller warns EX2E.MotivationBreakNoPermWp).
 * @returns {Promise<{ resolution, defenderPermWpDelta: { maxDelta, valueDelta } }|null>}
 */
export async function performMotivationRefuse({ record, defender }) {
  const w = defender.system?.willpower ?? { max: 0, value: 0 };
  if ((w.max ?? 0) <= 0) return null;

  const before = { max: w.max, value: w.value };
  const after  = applyRefusalMath(before.max, before.value);
  const defenderPermWpDelta = {
    maxDelta:   after.max   - before.max,
    valueDelta: after.value - before.value
  };

  await defender.update({
    "system.willpower.max":   after.max,
    "system.willpower.value": after.value
  }, { bypassPurchaseLock: true });

  // Bump campaign tracker successfulHits + defenderPermWpSpent
  const attackerId = record.attackerId;
  const existing   = defender.flags?.exalted2e?.motivationBreaks?.[attackerId];
  if (existing) {
    await defender.update({
      [`flags.exalted2e.motivationBreaks.${attackerId}.successfulHits`]:
        (existing.successfulHits ?? 0) + 1,
      [`flags.exalted2e.motivationBreaks.${attackerId}.defenderPermWpSpent`]:
        (existing.defenderPermWpSpent ?? 0) + 1
    });
  }

  return { resolution: _nullResolution("break-refused"), defenderPermWpDelta };
}

/**
 * Accept a Motivation Break: the defender's Motivation flips to the attacker's target.
 * @returns {Promise<{ resolution, brokenInThisAttack: true, brokenFromMotivation: string }>}
 */
export async function performMotivationBreak({ record, defender }) {
  const brokenFromMotivation = defender.system?.motivation ?? "";
  const targetMotivation     = record.targetMotivation ?? "";

  await defender.update({ "system.motivation": targetMotivation });

  // Mark campaign as broken + bump successfulHits
  const attackerId = record.attackerId;
  const existing   = defender.flags?.exalted2e?.motivationBreaks?.[attackerId];
  if (existing) {
    await defender.update({
      [`flags.exalted2e.motivationBreaks.${attackerId}.status`]:         "broken",
      [`flags.exalted2e.motivationBreaks.${attackerId}.successfulHits`]:
        (existing.successfulHits ?? 0) + 1
    });
  }

  return { resolution: _nullResolution("broken"), brokenInThisAttack: true, brokenFromMotivation };
}

/**
 * GM Disbelieve: the defender rolls Perception + Investigation (min 1 die) against the attacker's Essence to
 * drop the newest Illusion influence effect. Posts the roll card and the illusionDisbelieved/illusionHolds notice.
 * When no Illusion effect exists nothing is rolled (the caller warns EX2E.NoIllusionAE).
 * @returns {Promise<{ found: boolean, successes: number, disbelieved: boolean }>}
 */
export async function performDisbelieveRoll({ defender, attacker }, deps = {}) {
  const illusionAEs = defender.effects
    .filter(ae => ae.flags?.exalted2e?.socialInfluence && ae.flags.exalted2e.keyword === "Illusion")
    .sort((a, b) => b.id.localeCompare(a.id));
  if (illusionAEs.length === 0) return { found: false, successes: 0, disbelieved: false };
  const targetAE = illusionAEs[0];

  const per  = defender.system?.attributes?.perception?.value  ?? 0;
  const inv  = defender.system?.abilities?.investigation?.value ?? 0;
  const pool = Math.max(1, per + inv);
  const diff = attacker.system?.essence?.value ?? 1;

  const roll = await _dep(deps, "roll");
  const postNotice = await _dep(deps, "postNotice");
  const successes = await roll({ defender, pool, diff });
  const disbelieved = successes >= diff;
  if (disbelieved) {
    await targetAE.delete();
    await postNotice("illusionDisbelieved", { charm: targetAE.name }, { actor: defender });
  } else {
    await postNotice("illusionHolds", {}, { actor: defender });
  }
  return { found: true, successes, disbelieved };
}

/**
 * Refund everything the attack took. Writes to the defender and the attacker; the caller clears the card flags.
 * `record` needs: defenderId, attackerId, resolution, defenderMoteSpend, attackerExcMoteCost, attackerMoteType,
 * appliedInfluenceEffectIds, defenderPermWpDelta, brokenInThisAttack, brokenFromMotivation, isMotivationBreak.
 */
export async function reverseSocialAttack(record, deps = {}) {
  const resolution = record.resolution;
  const attacker = game.actors.get(record.attackerId);
  const defender = game.actors.get(record.defenderId);

  // Refund defender WP (existing 3a behavior — only meaningful for the
  // "resisted" outcome; perfect-defended and resisted-via-motes both
  // store wpSpentByDefender = 0).
  // A miss has no resolution, but it can still have motes to refund below.
  if (defender && resolution?.wpSpentByDefender > 0) {
    const current = defender.system?.willpower?.value ?? 0;
    const max = defender.system?.willpower?.max ?? 10;
    const restored = Math.min(max, current + resolution.wpSpentByDefender);
    await defender.update({ "system.willpower.value": restored });
  }

  // Reverse intimacy ablation damage.
  if (defender && resolution?.erodedIntimacyId) {
    if (resolution.intimacyDeletedOnErode && resolution.intimacySnapshot) {
      // Intimacy was deleted — re-create from snapshot.
      await defender.createEmbeddedDocuments("Item", [resolution.intimacySnapshot]);
    } else if (resolution.ablationDamageBefore !== null) {
      const intimacy = defender.items.get(resolution.erodedIntimacyId);
      if (intimacy) {
        const useIntensity = game.settings.get("exalted2e", "useIntimacyIntensity");
        if (resolution.erodedIntimacyStrengthBefore !== resolution.erodedIntimacyStrengthAfter) {
          const patch = { "system.ablationDamage": resolution.ablationDamageBefore };
          if (useIntensity) {
            patch["system.intensity"] = resolution.erodedIntimacyStrengthBefore;
          } else {
            patch["system.strength"] = resolution.erodedIntimacyStrengthBefore;
          }
          await intimacy.update(patch);
        } else {
          await intimacy.update({ "system.ablationDamage": resolution.ablationDamageBefore });
        }
      }
    }
  }

  // 3b addition: refund defender Excellency motes back to the same pools.
  const mb = record.defenderMoteSpend;
  if (defender && mb && (mb.fromPrimary > 0 || mb.fromSecondary > 0)) {
    const primary   = defender.system.motes?.[mb.primaryPool]   ?? { value: 0, max: 0 };
    const secondary = defender.system.motes?.[mb.secondaryPool] ?? { value: 0, max: 0 };
    await defender.update({
      [`system.motes.${mb.primaryPool}.value`]:
        Math.min(primary.max ?? 0, (primary.value ?? 0) + (Number(mb.fromPrimary) || 0)),
      [`system.motes.${mb.secondaryPool}.value`]:
        Math.min(secondary.max ?? 0, (secondary.value ?? 0) + (Number(mb.fromSecondary) || 0))
    });
  }

  // 3c-1: refund attacker Excellency motes (per-pool, capped at max).
  if (record.attackerExcMoteCost > 0) {
    const pool    = record.attackerMoteType === "personal" ? "personal" : "peripheral";
    const current = attacker.system?.motes?.[pool]?.value ?? 0;
    const max     = attacker.system?.motes?.[pool]?.max   ?? current;
    const capped  = Math.min(max, current + record.attackerExcMoteCost);
    await attacker.update({ [`system.motes.${pool}.value`]: capped });
  }

  // 3c-1: clear marker AEs stamped on Accept.
  if (defender && Array.isArray(record.appliedInfluenceEffectIds) && record.appliedInfluenceEffectIds.length > 0) {
    const clearSocialInfluenceEffects = await _dep(deps, "clearSocialInfluenceEffects");
    await clearSocialInfluenceEffects(defender, record.appliedInfluenceEffectIds);
  }

  // 3c-2: refund permanent Willpower if the defender refused this attack
  if (defender && record.defenderPermWpDelta) {
    const w = defender.system?.willpower ?? { max: 0, value: 0 };
    const restored = applyRefundMath(
      w.max ?? 0,
      w.value ?? 0,
      record.defenderPermWpDelta.valueDelta ?? 0
    );
    await defender.update({
      "system.willpower.max":   restored.max,
      "system.willpower.value": restored.value
    }, { bypassPurchaseLock: true });
    // Decrement campaign successfulHits + defenderPermWpSpent
    const attackerId = record.attackerId;
    const existing   = defender.flags?.exalted2e?.motivationBreaks?.[attackerId];
    if (existing) {
      await defender.update({
        [`flags.exalted2e.motivationBreaks.${attackerId}.successfulHits`]:
          Math.max(0, (existing.successfulHits ?? 0) - 1),
        [`flags.exalted2e.motivationBreaks.${attackerId}.defenderPermWpSpent`]:
          Math.max(0, (existing.defenderPermWpSpent ?? 0) - 1)
      });
    }
  }

  // 3c-2: restore the broken motivation if this attack broke it
  if (defender && record.brokenInThisAttack) {
    await defender.update({ "system.motivation": record.brokenFromMotivation ?? "" });
    const attackerId = record.attackerId;
    const existing   = defender.flags?.exalted2e?.motivationBreaks?.[attackerId];
    if (existing) {
      await defender.update({
        [`flags.exalted2e.motivationBreaks.${attackerId}.status`]: "active",
        [`flags.exalted2e.motivationBreaks.${attackerId}.successfulHits`]:
          Math.max(0, (existing.successfulHits ?? 0) - 1)
      });
    }
  }

  // 3c-2: decrement campaign attemptCount (this attack is being unwound entirely).
  // If attemptCount reaches 0, unset the campaign flag entirely.
  if (defender && record.isMotivationBreak) {
    const attackerId = record.attackerId;
    const existing   = defender.flags?.exalted2e?.motivationBreaks?.[attackerId];
    if (existing) {
      const newCount = Math.max(0, (existing.attemptCount ?? 0) - 1);
      if (newCount === 0) {
        await defender.update({
          [`flags.exalted2e.motivationBreaks.-=${attackerId}`]: null
        });
      } else {
        await defender.update({
          [`flags.exalted2e.motivationBreaks.${attackerId}.attemptCount`]: newCount
        });
      }
    }
  }
}
