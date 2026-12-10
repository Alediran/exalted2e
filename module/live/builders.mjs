// module/live/builders.mjs
// Pure event-field builders for plain rolls and charm activations.
// `t(key, data?)` is a localizer passed in by the caller. No Foundry globals.

/** Short cost tokens for an activation ledger, e.g. ["5m", "1wp"]. Same order as the chat card. */
export function ledgerCostParts(ledger) {
  const parts = [];
  const mb = ledger?.moteBreakdown;
  if (mb) {
    const total = (mb.fromPrimary ?? 0) + (mb.fromSecondary ?? 0);
    if (total > 0) parts.push(`${total}m`);
  }
  if (ledger?.willpower)  parts.push(`${ledger.willpower}wp`);
  if (ledger?.bashing)    parts.push(`${ledger.bashing}b`);
  if (ledger?.lethal)     parts.push(`${ledger.lethal}l`);
  if (ledger?.aggravated) parts.push(`${ledger.aggravated}a`);
  if (ledger?.xp)         parts.push(`${ledger.xp}xp`);
  return parts;
}

const costText = (ledger, t) => ledgerCostParts(ledger).join(", ") || t("EX2E.LiveCharmCostFree");

/**
 * Event fields for one evaluated roll (an ExaltedRollResult).
 * @param {object} result  { pool, dice, successes, botch, failure, flavor, actorName, stunt, moteCost }
 * @param {{ audience: string[], t: Function }} ctx
 */
export function rollEventFields(result, { audience, t }) {
  const label = result.botch
    ? t("EX2E.LiveRollBotch")
    : result.failure
      ? t("EX2E.LiveRollFailure")
      : result.successes === 1
        ? t("EX2E.LiveRollSuccessOne")
        : t("EX2E.LiveRollSuccesses", { count: result.successes });
  const dice = result.dice ?? [];
  const lines = [];
  if (result.actorName) lines.push(result.actorName);
  lines.push(label);
  lines.push(t("EX2E.LiveRollPool", { pool: result.pool, dice: dice.join(" ") }));
  if (result.stunt)    lines.push(t("EX2E.LiveRollStunt", { value: result.stunt }));
  if (result.moteCost) lines.push(t("EX2E.LiveRollMoteCost", { motes: result.moteCost }));
  return {
    family: "roll",
    type: "roll.result",
    audience,
    display: { title: result.flavor || t("EX2E.RollResultTitle"), lines, icon: "fa-solid fa-dice-d10" },
    payload: { pool: result.pool, dice: [...dice], successes: result.successes, botch: !!result.botch, flavor: result.flavor ?? "" },
  };
}

/** Event fields for one charm activation. entry = { charmId, charmName, actorName, ledger } */
export function charmActivationFields(entry, { audience, t }) {
  const lines = [];
  if (entry.actorName) lines.push(entry.actorName);
  lines.push(t("EX2E.LiveCharmCost", { cost: costText(entry.ledger, t) }));
  return {
    family: "charm",
    type: "charm.activated",
    audience,
    display: { title: t("EX2E.LiveCharmActivated", { name: entry.charmName }), lines, icon: "fa-solid fa-wand-magic-sparkles" },
    payload: {
      charmId: entry.charmId,
      ledger: entry.ledger ?? {},
      undo: {
        kind: "charm",
        record: { charmId: entry.charmId, actorId: entry.actorId, ledger: entry.ledger ?? {} },
        // Set for a Third Excellency used inside an ephemeral attack flow: { flowId, step, ownerId }.
        ...(entry.flow ? { flow: entry.flow } : {}),
      },
    },
  };
}

/** Tells every client that an attack flow reached damage, so its Third Excellency undo buttons go away. */
export function flowLockFields({ flowId, audience, t }) {
  return {
    flowId, family: "attack", type: "flow.lock", audience,
    display: { title: t("EX2E.LiveThirdExcLocked"), lines: [], icon: "" },
    payload: { flowId },
  };
}

/** Event fields for a batch of charms that fired together. */
export function combinedActivationFields(entries, { audience, t, title, actorName = "", actorId = "" }) {
  const lines = [];
  if (actorName) lines.push(actorName);
  for (const e of entries) lines.push(`${e.charmName}: ${costText(e.ledger, t)}`);
  return {
    family: "charm",
    type: "charm.combined",
    audience,
    display: { title, lines, icon: "fa-solid fa-wand-magic-sparkles" },
    payload: {
      charmIds: entries.map(e => e.charmId),
      undo: { kind: "charm", record: {
        combined: true, actorId,
        entries: entries.map(e => ({ charmId: e.charmId, actorId: e.actorId ?? actorId, ledger: e.ledger ?? {} })),
      } },
    },
  };
}

// ── Attack flow events (Phase 4c) ───────────────────────────────────────────

export const ATTACK_STEP = Object.freeze({
  DEFEND: "attack.defend", DAMAGE: "attack.damage", APPLY: "attack.apply", KNOCKDOWN: "attack.knockdown",
  THIRD_ATTACKER: "attack.thirdAttacker", THIRD_DEFENDER: "attack.thirdDefender",
  COUNTERATTACK: "attack.counterattack", POST_SOAK: "attack.postSoak",
});

const diceFaces = dice => (dice ?? []).map(d => (typeof d === "object" ? d.face : d)).join(" ");
const successLine = (n, t) => (n === 1 ? t("EX2E.LiveRollSuccessOne") : t("EX2E.LiveRollSuccesses", { count: n }));
const ICON_ATTACK = "fa-solid fa-khanda";

/** Toast: the attack roll. */
export function attackRolledFields(attack, { flowId, audience, t }) {
  return {
    flowId, family: "attack", type: "attack.rolled", audience,
    display: {
      title: t("EX2E.LiveAttackRolled", { actor: attack.actorName, target: attack.targetName || "—", weapon: attack.weaponName }),
      lines: [
        successLine(attack.successes, t),
        t("EX2E.LiveRollPool", { pool: attack.pool, dice: diceFaces(attack.dice) }),
        ...(attack.externalPenalty > 0 ? [t("EX2E.LiveAttackPenalty", { penalty: attack.externalPenalty })] : []),
      ],
      icon: ICON_ATTACK,
    },
    payload: { successes: attack.successes, targetId: attack.targetId },
  };
}

/** Modal for the defender side: Dodge, Parry or Take the hit. */
export function defensePromptFields(attack, { flowId, audience, t }) {
  return {
    flowId, family: "attack", type: "attack.defend", audience,
    display: {
      title: t("EX2E.LiveDefendTitle", { target: attack.targetName }),
      lines: [successLine(attack.successes, t)],
      icon: ICON_ATTACK,
    },
    payload: { stepInput: { attack, targetId: attack.targetId } },
    prompt: {
      header: t("EX2E.LiveDefendHeader", { actor: attack.actorName, weapon: attack.weaponName, successes: attack.successes }),
      step: ATTACK_STEP.DEFEND,
      choices: [
        { id: "dodge", label: t("EX2E.LiveDefendDodge", { dv: attack.targetDodgeDV }) },
        { id: "parry", label: t("EX2E.LiveDefendParry", { dv: attack.targetParryDV }) },
        { id: "hit",   label: t("EX2E.LiveDefendTakeHit") },
      ],
    },
  };
}

/** Modal for the attacker side (Step 4): Third Excellency reroll or pass. The charm cost is shown by activateCharm. */
export function thirdExcAttackerPromptFields(attack, { flowId, audience, t, stepInput }) {
  return {
    flowId, family: "attack", type: "attack.thirdAttacker", audience,
    display: {
      title: t("EX2E.ThirdExcellency"),
      lines: [successLine(attack.successes, t)],
      icon: ICON_ATTACK,
    },
    payload: { stepInput: stepInput ?? { attack, targetId: attack.targetId } },
    prompt: {
      header: t("EX2E.LiveThirdAttackerHeader", { actor: attack.actorName, successes: attack.successes }),
      step: ATTACK_STEP.THIRD_ATTACKER,
      choices: [
        { id: "reroll", label: t("EX2E.LiveThirdAttackerReroll") },
        { id: "pass",   label: t("EX2E.LiveThirdPass") },
      ],
    },
  };
}

/** Modal for the defender side (Step 5): Third Excellency DV bump or pass. */
export function thirdExcDefenderPromptFields(attack, { flowId, audience, t, stepInput }) {
  return {
    flowId, family: "attack", type: "attack.thirdDefender", audience,
    display: {
      title: t("EX2E.ThirdExcellency"),
      lines: [t("EX2E.LiveDefenseVs", { successes: attack.successes, type: attack.defense?.type ?? "manual", dv: attack.defense?.dv ?? 0 })],
      icon: ICON_ATTACK,
    },
    payload: { stepInput: stepInput ?? { attack, targetId: attack.targetId } },
    prompt: {
      header: t("EX2E.LiveThirdDefenderHeader", { actor: attack.targetName, dv: attack.defense?.dv ?? 0 }),
      step: ATTACK_STEP.THIRD_DEFENDER,
      choices: [
        { id: "bump", label: t("EX2E.LiveThirdDefenderBump") },
        { id: "pass", label: t("EX2E.LiveThirdPass") },
      ],
    },
  };
}

/** Modal for the defender side (Step 9): Counterattack or pass. The dialog and the charm cost come from the handler. */
export function counterattackPromptFields(attack, { flowId, audience, t, stepInput }) {
  return {
    flowId, family: "attack", type: "attack.counterattack", audience,
    display: {
      title: t("EX2E.LiveCounterattackTitle"),
      lines: [t("EX2E.LiveDefenseVs", { successes: attack.successes, type: attack.defense?.type ?? "manual", dv: attack.defense?.dv ?? 0 })],
      icon: ICON_ATTACK,
    },
    payload: { stepInput: stepInput ?? { attack, targetId: attack.targetId } },
    prompt: {
      header: t("EX2E.LiveCounterattackHeader", { defender: attack.targetName, attacker: attack.actorName }),
      step: ATTACK_STEP.COUNTERATTACK,
      choices: [
        { id: "counter", label: t("EX2E.LiveCounterattackButton") },
        { id: "pass",    label: t("EX2E.LiveCounterattackPass") },
      ],
    },
  };
}

/**
 * Modal for the defender side: spend motes to cut the post-soak damage pool, or pass.
 * The dialog that asks how many motes comes from the handler. `offer` is postSoakMoteOffer().
 */
export function postSoakPromptFields(attack, offer, { flowId, audience, t, stepInput }) {
  return {
    flowId, family: "attack", type: "attack.postSoak", audience,
    display: {
      title: t("EX2E.PostSoakMoteSpendTitle", { name: attack.targetName }),
      lines: [t("EX2E.LivePostSoakLine", { rate: offer.rate, available: offer.available, damage: offer.damage })],
      icon: ICON_ATTACK,
    },
    payload: { stepInput },
    prompt: {
      header: t("EX2E.LivePostSoakHeader", { defender: attack.targetName, attacker: attack.actorName }),
      step: ATTACK_STEP.POST_SOAK,
      choices: [
        { id: "spend", label: t("EX2E.LivePostSoakSpend") },
        { id: "pass",  label: t("EX2E.LivePostSoakPass") },
      ],
    },
  };
}

/** Toast: how the defense came out. `outcome` is computeAttackOutcome(attack). */
export function defenseResultFields(attack, outcome, { flowId, audience, t }) {
  const dv = attack.defense?.dv ?? 0;
  const lines = [t("EX2E.LiveDefenseVs", { successes: attack.successes, type: attack.defense?.type ?? "manual", dv })];
  if (outcome.perfectDefense && attack.perfectDefenseCharm) lines.push(t("EX2E.LiveDefensePerfect", { charm: attack.perfectDefenseCharm }));
  if (outcome.hardnessStops) lines.push(t("EX2E.LiveHardnessStops", { pool: outcome.rawDamagePool, hardness: attack.targetHardness ?? 0 }));
  const title = outcome.hit
    ? t("EX2E.LiveDefenseHit", { threshold: outcome.threshold })
    : t("EX2E.LiveDefenseMiss", { margin: Math.max(0, dv - attack.successes) });
  const payload = { hit: !!outcome.hit, threshold: outcome.threshold ?? 0 };
  // A missed homing attack may be fired again once (see homing.mjs).
  if (outcome.showHomingReattack) {
    payload.homing = { attackerId: attack.actorId, weaponId: attack.weaponId, modeIndex: attack.modeIndex ?? 0, targetId: attack.targetId };
  }
  return {
    flowId, family: "attack", type: "attack.defense", audience,
    display: { title, lines, icon: ICON_ATTACK },
    payload,
  };
}

/** Modal for the attacker side: roll damage. `stepInput` is what the handler needs. */
export function damagePromptFields(attack, outcome, { flowId, audience, t, stepInput }) {
  return {
    flowId, family: "attack", type: "attack.damage", audience,
    display: {
      title: t("EX2E.LiveDamageTitle", { target: attack.targetName }),
      lines: [t("EX2E.LiveDamagePoolLine", { pool: outcome.rawDamagePool, soak: outcome.effectiveTargetSoak })],
      icon: ICON_ATTACK,
    },
    payload: { stepInput },
    prompt: { step: ATTACK_STEP.DAMAGE, choices: [{ id: "roll", label: t("EX2E.LiveDamageRollChoice") }] },
  };
}

/** Toast: the damage roll. `dmg` is the rollDamageStep result. */
export function damageResultFields(attack, dmg, { flowId, audience, t }) {
  return {
    flowId, family: "attack", type: "attack.damageRolled", audience,
    display: {
      title: t("EX2E.LiveDamageRolled", { damage: dmg.rawDamage, type: dmg.damageResult.damageTypeLabel }),
      lines: [t("EX2E.LiveRollPool", { pool: dmg.effectivePool, dice: diceFaces(dmg.damageResult.diceDetails) })],
      icon: ICON_ATTACK,
    },
    payload: { rawDamage: dmg.rawDamage },
  };
}

/** Modal for the defender side: apply the damage. */
export function applyPromptFields(attack, damageResult, { flowId, audience, t, stepInput }) {
  const vars = { damage: damageResult.rawDamage, type: damageResult.damageTypeLabel };
  return {
    flowId, family: "attack", type: "attack.apply", audience,
    display: { title: t("EX2E.LiveApplyTitle", { target: attack.targetName }), lines: [t("EX2E.LiveApplyLine", vars)], icon: ICON_ATTACK },
    payload: { stepInput },
    prompt: { step: ATTACK_STEP.APPLY, choices: [{ id: "apply", label: t("EX2E.LiveApplyChoice", vars) }] },
  };
}

/** Toast: damage was applied. `applied` is the apply step result. */
export function appliedFields(applied, typeLabel, { flowId, audience, t }) {
  return {
    flowId, family: "attack", type: "attack.applied", audience,
    display: {
      title: t("EX2E.LiveDamageApplied", { target: applied.targetName, damage: applied.rawDamage, type: typeLabel }),
      lines: [], icon: "fa-solid fa-heart-crack",
    },
    payload: {
      rawDamage: applied.rawDamage,
      ...(applied.healthBefore && applied.targetId ? {
        undo: { kind: "damage", targetId: applied.targetId, targetName: applied.targetName, before: applied.healthBefore },
      } : {}),
    },
  };
}

/** Toast: knockback, stun, knockdown pending. Null when nothing fired. */
export function knockbackFields(resolution, targetName, { flowId, audience, t }) {
  if (!resolution) return null;
  const lines = [];
  if (resolution.fired) lines.push(t("EX2E.LiveKnockbackFired", { distance: resolution.distance }));
  if (resolution.stunFired) lines.push(t("EX2E.LiveStunned", { target: targetName }));
  if (resolution.knockdownPending) lines.push(t("EX2E.LiveKnockdownPending", { target: targetName }));
  if (resolution.knockdownResolution === "auto-knocked-down") lines.push(t("EX2E.LiveKnockdownFailed", { target: targetName }));
  if (!lines.length) return null;
  return {
    flowId, family: "attack", type: "attack.knockback", audience,
    display: { title: targetName, lines, icon: "fa-solid fa-person-falling" },
    payload: { resolution },
  };
}

/** Modal for the defender side: roll knockdown resist. */
export function knockdownPromptFields(targetName, { flowId, audience, t, stepInput }) {
  return {
    flowId, family: "attack", type: "attack.knockdown", audience,
    display: { title: t("EX2E.LiveKnockdownPending", { target: targetName }), lines: [], icon: "fa-solid fa-person-falling" },
    payload: { stepInput },
    prompt: { step: ATTACK_STEP.KNOCKDOWN, choices: [{ id: "roll", label: t("EX2E.LiveKnockdownChoice") }] },
  };
}

/**
 * Toast: the clinch control roll after a Clinch hit. Not a prompt; no flow is needed.
 * @param {{ controllerName: string, heldName: string, attackerSuccesses: number, defenderSuccesses: number,
 *           established: boolean, controlMargin: number }} r
 */
export function clinchControlFields(r, { flowId, audience, t }) {
  return {
    ...(flowId ? { flowId } : {}),
    family: "attack", type: "attack.clinchControl", audience,
    display: {
      title: r.established
        ? t("EX2E.LiveClinchEstablished", { controller: r.controllerName, held: r.heldName, margin: r.controlMargin })
        : t("EX2E.LiveClinchFailed", { controller: r.controllerName, held: r.heldName }),
      lines: [
        t("EX2E.LiveClinchSuccesses", { name: r.controllerName, count: r.attackerSuccesses }),
        t("EX2E.LiveClinchSuccesses", { name: r.heldName, count: r.defenderSuccesses }),
      ],
      icon: r.established ? "fa-solid fa-hands-praying" : "fa-solid fa-xmark",
    },
    payload: { established: !!r.established, controlMargin: r.controlMargin ?? 0, controller: r.controllerName, held: r.heldName },
  };
}

const CLINCH_ACTION_ICON = {
  hold: "fa-solid fa-hand", crush: "fa-solid fa-hand-fist", throw: "fa-solid fa-person-falling", release: "fa-solid fa-door-open",
};
const CLINCH_ACTION_TITLE = {
  hold: "EX2E.LiveClinchHold", crush: "EX2E.LiveClinchCrush", throw: "EX2E.LiveClinchThrow", release: "EX2E.LiveClinchRelease",
};

/**
 * Toast: a clinch sub-action (hold, crush, throw, release). Not a prompt; no flow is needed.
 * @param {{ subAction: string, controllerName: string, heldName: string, damage?: number, prone?: boolean }} r
 */
export function clinchActionFields(r, { flowId, audience, t }) {
  const lines = [];
  if ((r.subAction === "crush" || r.subAction === "throw") && r.damage) lines.push(t("EX2E.LiveClinchDamage", { damage: r.damage }));
  if (r.subAction === "throw" && r.prone) lines.push(t("EX2E.LiveClinchProne", { held: r.heldName }));
  if (r.subAction === "throw" || r.subAction === "release") lines.push(t("EX2E.ClinchEnded"));
  return {
    ...(flowId ? { flowId } : {}),
    family: "attack", type: "attack.clinchAction", audience,
    display: {
      title: t(CLINCH_ACTION_TITLE[r.subAction] ?? CLINCH_ACTION_TITLE.hold, { controller: r.controllerName, held: r.heldName }),
      lines,
      icon: CLINCH_ACTION_ICON[r.subAction] ?? CLINCH_ACTION_ICON.hold,
    },
    payload: {
      subAction: r.subAction, controller: r.controllerName, held: r.heldName,
      ...(r.damage ? { damage: r.damage } : {}),
    },
  };
}

/**
 * Event fields for a notice card (the short "something happened" lines).
 * @param {string} kind  key of NOTICE_KINDS
 * @param {object} spec  output of buildNoticeSpec: { icon, title, subtitle, banner?, gm? }
 * @param {{ audience: string[] }} ctx
 */
export function noticeEventFields(kind, spec, { audience }) {
  const lines = [spec.subtitle];
  if (spec.banner?.text) lines.push(spec.banner.text);
  return {
    family: "system", type: `notice.${kind}`, audience,
    display: { title: spec.title, lines, icon: spec.icon },
    payload: { kind, state: spec.banner?.state ?? null, gm: !!spec.gm },
  };
}

/** A plain toast in the attack family. */
export function noticeFields(key, data, { flowId, audience, t }) {
  return {
    flowId, family: "attack", type: "attack.notice", audience,
    display: { title: data ? t(key, data) : t(key), lines: [], icon: ICON_ATTACK },
    payload: {},
  };
}
