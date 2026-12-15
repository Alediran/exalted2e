// module/live/builders.mjs
// Pure event-field builders for plain rolls and charm activations.
// `t(key, data?)` is a localizer passed in by the caller. No Foundry globals.

/** Short cost tokens for an activation ledger, e.g. ["5m", "1wp"]. Same order as the chat card. */
export function ledgerCostParts(ledger) {
  const parts = [];
  const mb = ledger?.moteBreakdown;
  // Infinite Mastery commits extra motes on top of the base cost.
  const total = (mb ? (mb.fromPrimary ?? 0) + (mb.fromSecondary ?? 0) : 0) + (Number(ledger?.masteryCommitted) || 0);
  if (total > 0) parts.push(`${total}m`);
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

// ── Resist prompts (Phase 11) ───────────────────────────────────────────────
// The status resist card and the hazard resistance card as prompt modals. The handler runs on the
// client of whoever answers (an owner of the resisting actor, or a GM), so its writes are allowed.

export const RESIST_STEP = Object.freeze({ STATUS: "resist.status", HAZARD: "resist.hazard" });

const RESIST_CHOICES = t => [
  { id: "roll", label: t("EX2E.LiveResistRollChoice") },
  { id: "skip", label: t("EX2E.LiveResistSkipChoice") },
];

/**
 * Modal for the resisting side: roll the resist for a status an attack charm inflicted, or skip.
 * @param {{ targetActorId: string, targetName: string, attackerName: string, charmName: string, status: string,
 *           resistPool: string, resistDice?: number, onFail: string }} data  same shape as the card data
 */
export function statusResistPromptFields(data, { flowId, audience, t }) {
  const dice = Number.isFinite(data.resistDice)
    ? t("EX2E.LiveResistPoolDice", { dice: data.resistDice })
    : t("EX2E.LiveResistPoolFormula", { pool: data.resistPool });
  return {
    flowId, family: "status", type: "status.resist", audience,
    display: {
      title: t("EX2E.LiveStatusResistTitle", { target: data.targetName, status: data.status }),
      lines: [dice],
      icon: "fa-solid fa-shield-halved",
    },
    payload: { stepInput: {
      targetActorId: data.targetActorId, status: data.status, onFail: data.onFail,
      resistPool: data.resistPool, resistDice: data.resistDice,
    } },
    prompt: {
      header: t("EX2E.LiveStatusResistHeader", { attacker: data.attackerName, charm: data.charmName, target: data.targetName, status: data.status }),
      step: RESIST_STEP.STATUS,
      choices: RESIST_CHOICES(t),
    },
  };
}

/**
 * Modal for the resisting side: roll Stamina + Resistance against a hazard, or skip.
 * @param {{ actorId: string, actorName: string, hazardName: string, damagePool: string, traumaType: string,
 *           traumaLine: string, difficulty: number }} data
 */
export function hazardResistPromptFields(data, { flowId, audience, t }) {
  return {
    flowId, family: "system", type: "hazard.resist", audience,
    display: {
      title: data.hazardName,
      lines: [t("EX2E.LiveHazardResistLine", { difficulty: data.difficulty }), data.traumaLine],
      icon: "fa-solid fa-triangle-exclamation",
    },
    payload: { stepInput: {
      actorId: data.actorId, hazardName: data.hazardName, damagePool: data.damagePool,
      traumaType: data.traumaType, difficulty: data.difficulty,
    } },
    prompt: {
      header: t("EX2E.LiveHazardResistHeader", { actor: data.actorName, hazard: data.hazardName, difficulty: data.difficulty }),
      step: RESIST_STEP.HAZARD,
      choices: RESIST_CHOICES(t),
    },
  };
}

/** Toast: how a status resist came out. `r` is the step result plus the target and status names. */
export function statusResistResultFields(r, { flowId, audience, t }) {
  const key = r.resisted ? "EX2E.LiveStatusResisted" : "EX2E.LiveStatusNotResisted";
  const line = r.autoFail
    ? t("EX2E.LiveResistNoDice")
    : r.successes > 1 ? t("EX2E.LiveRollSuccesses", { count: r.successes })
    : r.successes === 1 ? t("EX2E.LiveRollSuccessOne")
    : t("EX2E.LiveRollFailure");
  return {
    flowId, family: "status", type: "status.resistResult", audience,
    display: { title: t(key, { target: r.targetName, status: r.status }), lines: [line], icon: "fa-solid fa-shield-halved" },
    payload: { resisted: !!r.resisted, successes: r.successes ?? 0 },
  };
}

/** A plain toast for a resist flow (skipped, cancelled, timed out). */
export function resistNoticeFields(key, data, { flowId, audience, t, family = "system" }) {
  return {
    flowId, family, type: "resist.notice", audience,
    display: { title: data ? t(key, data) : t(key), lines: [], icon: "fa-solid fa-shield-halved" },
    payload: {},
  };
}

// ── Limit Break and Act of Villainy prompts (Phase 12) ─────────────────────
// The Limit Break card (Full Break / Partial Control) and the Act of Villainy card (Roll) as prompt modals.
// The handler runs on the client of whoever answers (an owner of the actor, or a GM).

export const LIMIT_STEP = Object.freeze({ BREAK: "limit.break", VILLAINY: "limit.villainy" });

/**
 * Modal: the character hit Limit 10. Full Break (regain willpower) or Partial Control.
 * @param {{ actorId: string, actorName: string, virtueFlawId: string, virtueName: string,
 *           localizedVirtue: string, virtueRating: number }} data
 */
export function limitBreakPromptFields(data, { flowId, audience, t }) {
  return {
    flowId, family: "status", type: "limit.break", audience,
    display: {
      title: t("EX2E.LiveLimitBreakTitle", { actor: data.actorName }),
      lines: [`${data.virtueName}: ${data.localizedVirtue} ${data.virtueRating}`],
      icon: "fa-solid fa-heart-crack",
    },
    payload: { stepInput: { actorId: data.actorId, virtueFlawId: data.virtueFlawId, virtueRating: data.virtueRating } },
    prompt: {
      header: t("EX2E.LiveLimitBreakHeader", { actor: data.actorName, virtue: data.virtueName }),
      step: LIMIT_STEP.BREAK,
      choices: [
        { id: "full", label: t("EX2E.LimitBreakFull", { value: data.virtueRating }) },
        { id: "partial", label: t("EX2E.LimitBreakPartial") },
      ],
    },
  };
}

/** Toast: how the Limit Break was resolved. `r` is the step result plus the actor name. */
export function limitBreakResultFields(r, { flowId, audience, t }) {
  const full = r.choice === "full";
  return {
    flowId, family: "status", type: "limit.breakResult", audience,
    display: {
      title: full
        ? t("EX2E.LiveLimitBreakFull", { actor: r.actorName, value: r.willpowerGained ?? 0 })
        : t("EX2E.LiveLimitBreakPartial", { actor: r.actorName }),
      lines: [t("EX2E.LiveLimitReset")],
      icon: "fa-solid fa-heart-crack",
    },
    payload: { choice: r.choice, willpowerGained: r.willpowerGained ?? 0 },
  };
}

/**
 * Modal: roll the Act of Villainy pool, or skip.
 * @param {{ actorId: string, actorName: string, pool: number, stunt: number,
 *           selectedVirtues: { label: string, value: number }[] }} data
 */
export function villainyPromptFields(data, { flowId, audience, t }) {
  const lines = (data.selectedVirtues ?? []).map(v => `${t(v.label)}: ${v.value}`);
  if (data.stunt) lines.push(`${t("EX2E.StuntBonus")}: ${data.stunt}`);
  lines.push(`${t("EX2E.Pool")}: ${data.pool}`);
  return {
    flowId, family: "status", type: "villainy.roll", audience,
    display: { title: t("EX2E.LiveVillainyTitle", { actor: data.actorName }), lines, icon: "fa-solid fa-skull" },
    payload: { stepInput: { actorId: data.actorId, actorName: data.actorName, pool: data.pool, stunt: data.stunt ?? 0 } },
    prompt: {
      header: t("EX2E.LiveVillainyHeader", { actor: data.actorName, pool: data.pool }),
      step: LIMIT_STEP.VILLAINY,
      choices: [
        { id: "roll", label: t("EX2E.Roll") },
        { id: "skip", label: t("EX2E.LiveVillainySkipChoice") },
      ],
    },
  };
}

/** Toast: the Act of Villainy roll and the new Limit. `r` is the step result plus the actor name. */
export function villainyResultFields(r, { flowId, audience, t }) {
  return {
    flowId, family: "status", type: "villainy.result", audience,
    display: {
      title: t("EX2E.LiveVillainyResult", { actor: r.actorName, successes: r.successes }),
      lines: [t("EX2E.LiveVillainyLimit", { before: r.limitBefore, after: r.limitAfter })],
      icon: "fa-solid fa-skull",
    },
    payload: { successes: r.successes, limitBefore: r.limitBefore, limitAfter: r.limitAfter },
  };
}

/** A plain toast for a limit flow (skipped, cancelled, timed out, failed). */
export function limitNoticeFields(key, data, { flowId, audience, t }) {
  return {
    flowId, family: "status", type: "limit.notice", audience,
    display: { title: data ? t(key, data) : t(key), lines: [], icon: "fa-solid fa-heart-crack" },
    payload: {},
  };
}

// ── Button cards (Phase 13) ─────────────────────────────────────────────────
// The DB flux card (Apply Flux), the Gremlin Syndrome alert (Convert) and the declared Flurry card (one
// attack button per action) as prompt modals. The handler runs on the client of whoever answers.

export const BTN_STEP = Object.freeze({ FLUX: "btn.flux", GREMLIN: "btn.gremlin", FLURRY: "btn.flurry", BLASPHEMY: "btn.blasphemy", EXHAUSTION: "btn.exhaustion" });

const skipChoice = t => ({ id: "skip", label: t("EX2E.LiveButtonSkipChoice") });

/**
 * Modal: a Dragon-Blooded anima flux tier was reached. Apply the flux damage or skip.
 * @param {{ actorId: string, actorName: string, tier: string, tierLabel: string,
 *           intervalText: string, soakText: string, rangeText: string }} data  same shape as the card data
 */
export function fluxPromptFields(data, { flowId, audience, t }) {
  return {
    flowId, family: "status", type: "flux.apply", audience,
    display: {
      title: data.tierLabel,
      lines: [data.actorName, data.intervalText, data.soakText, data.rangeText],
      icon: "fa-solid fa-fire",
    },
    payload: { stepInput: { actorId: data.actorId, tier: data.tier } },
    prompt: {
      header: t("EX2E.LiveFluxHeader", { actor: data.actorName, tier: data.tierLabel }),
      step: BTN_STEP.FLUX,
      choices: [{ id: "apply", label: t("EX2E.DBFluxApply") }, skipChoice(t)],
    },
  };
}

/** Toast: the flux hit `r.count` targets. `r` is the step result plus the actor name. */
export function fluxResultFields(r, { flowId, audience, t }) {
  return {
    flowId, family: "status", type: "flux.result", audience,
    display: { title: t("EX2E.LiveFluxApplied", { actor: r.actorName, count: r.count }), lines: [], icon: "fa-solid fa-fire" },
    payload: { count: r.count },
  };
}

/** Modal: Gremlin Syndrome. Convert the actor's tokens to hostile, or leave them. @param {{ actorId: string, actorName: string }} data */
export function gremlinPromptFields(data, { flowId, audience, t }) {
  return {
    flowId, family: "system", type: "gremlin.convert", audience,
    display: {
      title: t("EX2E.GremlinSyndromeAlertHeader"),
      lines: [t("EX2E.GremlinSyndromeAlertBody", { name: data.actorName })],
      icon: "fa-solid fa-skull",
    },
    payload: { stepInput: { actorId: data.actorId } },
    prompt: {
      header: t("EX2E.LiveGremlinHeader", { actor: data.actorName }),
      step: BTN_STEP.GREMLIN,
      choices: [{ id: "convert", label: t("EX2E.GremlinConvertButton") }, skipChoice(t)],
    },
  };
}

/**
 * Modal: pick the next attack of a declared Flurry. Each choice id is the action's index in the declared list.
 * @param {{ actorId: string, actorName: string, dicePenalty: number, dvPenalty: number,
 *           attacks: { index: number, name: string, weaponId: string, modeIndex: number }[] }} data  `attacks` = the ones still unused
 */
export function flurryPromptFields(data, { flowId, audience, t }) {
  return {
    flowId, family: "attack", type: "flurry.attack", audience,
    display: {
      title: t("EX2E.LiveFlurryTitle", { actor: data.actorName }),
      lines: [t("EX2E.LiveFlurryPenalty", { dice: data.dicePenalty, dv: data.dvPenalty })],
      icon: "fa-solid fa-list-ol",
    },
    payload: { stepInput: {
      actorId: data.actorId,
      attacks: data.attacks.map(a => ({ index: a.index, weaponId: a.weaponId, modeIndex: a.modeIndex })),
    } },
    prompt: {
      header: t("EX2E.LiveFlurryHeader", { actor: data.actorName, count: data.attacks.length }),
      step: BTN_STEP.FLURRY,
      choices: [
        ...data.attacks.map(a => ({ id: String(a.index), label: t("EX2E.LiveFlurryAttackChoice", { n: a.index + 1, name: a.name }) })),
        { id: "done", label: t("EX2E.LiveFlurryDoneChoice") },
      ],
    },
  };
}

/**
 * Modal (GMs only): an Infernal activated a Blasphemy charm. Roll the Celestial sensing rolls or skip.
 * @param {{ infernalId: string, infernalName: string, essence: number, difficulty: number,
 *           charmName: string, charmImg?: string, sceneName?: string }} data  same shape as the alert card data
 */
export function blasphemyPromptFields(data, { flowId, audience, t }) {
  const who = { infernal: data.infernalName, charm: data.charmName };
  const lines = [t("EX2E.LiveBlasphemyLine", who)];
  if (data.sceneName) lines.push(t("EX2E.LiveBlasphemyScene", { scene: data.sceneName }));
  lines.push(t("EX2E.LiveBlasphemyDifficulty", { difficulty: data.difficulty }));
  return {
    flowId, family: "system", type: "blasphemy.alert", audience,
    display: { title: t("EX2E.BlasphemyAlertHeader"), lines, icon: "fa-solid fa-triangle-exclamation" },
    payload: { stepInput: { infernalId: data.infernalId, essence: data.essence } },
    prompt: {
      header: t("EX2E.LiveBlasphemyHeader", who),
      step: BTN_STEP.BLASPHEMY,
      choices: [{ id: "roll", label: t("EX2E.BlasphemyRollSensing") }, skipChoice(t)],
    },
  };
}

/**
 * Modal (a unit's owners and the GMs): after a mass combat attack, roll Exhaustion for this unit or skip.
 * One prompt per unit. The roll itself shows the unit action toast.
 * @param {{ actorId: string, actorName: string, charged?: boolean }} data  `actorId` is the card key id (token id for unlinked units)
 */
export function exhaustionPromptFields(data, { flowId, audience, t }) {
  const header = t("EX2E.LiveExhaustionHeader", { unit: data.actorName });
  const lines = [header];
  if (data.charged) lines.push(t("EX2E.LiveExhaustionCharged", { unit: data.actorName }));
  return {
    flowId, family: "attack", type: "exhaustion.roll", audience,
    display: { title: t("EX2E.RollExhaustion"), lines, icon: "fa-solid fa-heart-pulse" },
    payload: { stepInput: { actorId: data.actorId, charged: !!data.charged } },
    prompt: {
      header,
      step: BTN_STEP.EXHAUSTION,
      choices: [{ id: "roll", label: t("EX2E.RollExhaustion") }, skipChoice(t)],
    },
  };
}

/** A plain toast for a button card flow (skipped, cancelled, timed out, failed). */
export function buttonNoticeFields(key, data, { flowId, audience, t, family, icon }) {
  return {
    flowId, family, type: "button.notice", audience,
    display: { title: data ? t(key, data) : t(key), lines: [], icon },
    payload: {},
  };
}

// ── Social attacks (Phase 14) ──

export const SOCIAL_STEP = Object.freeze({ DEFEND: "social.defend", RESOLVE: "social.resolve", DISBELIEVE: "social.disbelieve" });
const ICON_SOCIAL = "fa-solid fa-comments";

// Outcome id to its flat lang key.
const SOCIAL_OUTCOME_KEY = Object.freeze({
  "perfect-defended":   "EX2E.LiveSocialOutcomePerfectDefended",
  "miss":               "EX2E.LiveSocialOutcomeMiss",
  "resisted-via-motes": "EX2E.LiveSocialOutcomeResistedViaMotes",
  "resisted":           "EX2E.LiveSocialOutcomeResisted",
  "accepted-narration": "EX2E.LiveSocialOutcomeAcceptedNarration",
  "accepted-eroded":    "EX2E.LiveSocialOutcomeAcceptedEroded",
  "accepted-ablation":  "EX2E.LiveSocialOutcomeAcceptedAblation",
  "break-refused":      "EX2E.LiveSocialOutcomeBreakRefused",
  "broken":             "EX2E.LiveSocialOutcomeBroken",
});

/** The record slice that goes to handlers in `payload.stepInput` (JSON-safe, no more than needed). */
export const socialStepInput = record => ({ record });

/** Toast: the attacker rolled. `d` = { attackerName, defenderName, intentLabel, rollSuccesses, preStep2EffectiveMDV, lines? } */
export function socialAttackRolledFields(d, { flowId, audience, t }) {
  return {
    flowId, family: "attack", type: "social.rolled", audience,
    display: {
      title: t("EX2E.LiveSocialAttackTitle", { attacker: d.attackerName, defender: d.defenderName }),
      lines: [
        t("EX2E.LiveSocialIntentLine", { intent: d.intentLabel }),
        t("EX2E.LiveSocialRolledLine", { successes: d.rollSuccesses, mdv: d.preStep2EffectiveMDV }),
        ...(d.targetMotivation ? [t("EX2E.LiveSocialTargetMotivationLine", { motivation: d.targetMotivation })] : []),
        ...(d.lines ?? []),
      ],
      icon: ICON_SOCIAL,
    },
    payload: { rollSuccesses: d.rollSuccesses },
  };
}

/** Modal for the defender's owners and the GMs: open the Step 2 dialog. */
export function socialDefendPromptFields(d, { flowId, audience, t }) {
  return {
    flowId, family: "attack", type: "social.defend", audience,
    display: {
      title: t("EX2E.LiveSocialAttackTitle", { attacker: d.attackerName, defender: d.defenderName }),
      lines: [t("EX2E.LiveSocialRolledLine", { successes: d.record.rollSuccesses, mdv: d.record.preStep2EffectiveMDV })],
      icon: ICON_SOCIAL,
    },
    payload: { stepInput: socialStepInput(d.record) },
    prompt: {
      header: t("EX2E.LiveSocialDefendHeader", { attacker: d.attackerName, defender: d.defenderName, successes: d.record.rollSuccesses }),
      step: SOCIAL_STEP.DEFEND,
      choices: [{ id: "defend", label: t("EX2E.LiveSocialDefendChoice") }],
    },
  };
}

/**
 * Modal after a hit: Resist (only when `canAfford`) or Accept. A Motivation Break offers Refuse (only when
 * `canRefuse` is not false: the defender has permanent Willpower) or Break instead.
 */
export function socialResolvePromptFields(d, { flowId, audience, t }) {
  const wp = d.record.wpToResist ?? 0;
  const choices = [];
  let header;
  if (d.record.isMotivationBreak) {
    if (d.canRefuse !== false) choices.push({ id: "refuse", label: t("EX2E.LiveSocialRefuseChoice") });
    choices.push({ id: "break", label: t("EX2E.LiveSocialBreakChoice") });
    header = t("EX2E.LiveSocialBreakHeader", {
      defender: d.defenderName, motivation: d.record.targetMotivation ?? "", attempt: d.record.campaignAttemptCount ?? 1 });
  } else {
    if (d.canAfford) choices.push({ id: "resist", label: t("EX2E.LiveSocialResistChoice", { wp }) });
    choices.push({ id: "accept", label: t("EX2E.LiveSocialAcceptChoice") });
    header = t("EX2E.LiveSocialResolveHeader", { defender: d.defenderName, wp });
  }
  return {
    flowId, family: "attack", type: "social.resolve", audience,
    display: { title: t("EX2E.LiveSocialAttackTitle", { attacker: d.attackerName, defender: d.defenderName }), lines: [], icon: ICON_SOCIAL },
    payload: { stepInput: socialStepInput(d.record) },
    prompt: {
      header,
      step: SOCIAL_STEP.RESOLVE,
      choices,
    },
  };
}

/** GM-only modal after an Illusion influence was applied: roll Disbelieve or skip. */
export function socialDisbelievePromptFields(d, { flowId, audience, t }) {
  return {
    flowId, family: "attack", type: "social.disbelieve", audience,
    display: { title: t("EX2E.LiveSocialAttackTitle", { attacker: d.attackerName, defender: d.defenderName }), lines: [], icon: ICON_SOCIAL },
    payload: { stepInput: socialStepInput(d.record) },
    prompt: {
      header: t("EX2E.LiveSocialDisbelieveHeader", { attacker: d.attackerName, defender: d.defenderName }),
      step: SOCIAL_STEP.DISBELIEVE,
      choices: [{ id: "roll", label: t("EX2E.LiveSocialDisbelieveRoll") }, skipChoice(t)],
    },
  };
}

/** The Undo record. `actorId` is the defender so `undoActorId` and the audience work. */
export function socialUndoRecord(record) {
  return {
    actorId: record.defenderId, defenderId: record.defenderId, attackerId: record.attackerId,
    resolution: record.resolution ?? null,
    defenderMoteSpend: record.defenderMoteSpend ?? null,
    attackerExcMoteCost: record.attackerExcMoteCost ?? 0,
    attackerMoteType: record.attackerMoteType ?? "peripheral",
    appliedInfluenceEffectIds: record.appliedInfluenceEffectIds ?? [],
    defenderPermWpDelta: record.defenderPermWpDelta ?? null,
    brokenInThisAttack: !!record.brokenInThisAttack,
    brokenFromMotivation: record.brokenFromMotivation ?? null,
    isMotivationBreak: !!record.isMotivationBreak,
  };
}

/**
 * Final toast with the Undo. Outcome lines come from `record.resolution.outcome` or the Step 2 result:
 * perfect-defended, resisted-via-motes, resisted, accepted-narration, accepted-eroded, accepted-ablation, or a miss (hit false, no resolution).
 */
export function socialResultFields(d, { flowId, audience, t }) {
  const r = d.record, res = r.resolution;
  const lines = [];
  let outcome;
  if (r.perfectDefense)                           { outcome = "perfect-defended"; lines.push(t("EX2E.LiveSocialPerfectDefense", { defender: d.defenderName })); }
  else if (!r.hit)                                { outcome = "miss";             lines.push(t("EX2E.LiveSocialMiss", { net: Math.max(0, (r.rollSuccesses ?? 0) - (r.effectiveMDV ?? 0)) })); }
  else if (res?.outcome === "resisted-via-motes") { outcome = res.outcome;        lines.push(t("EX2E.LiveSocialResistedMotes", { defender: d.defenderName })); }
  else if (res?.outcome === "resisted")           { outcome = res.outcome;        lines.push(t("EX2E.LiveSocialResisted", { defender: d.defenderName, wp: res.wpSpentByDefender })); }
  else if (res?.outcome === "break-refused")      { outcome = res.outcome;        lines.push(t("EX2E.LiveSocialBreakRefused", { defender: d.defenderName })); }
  else if (res?.outcome === "broken")             { outcome = res.outcome;        lines.push(t("EX2E.LiveSocialBroken", { defender: d.defenderName, motivation: r.targetMotivation ?? "" })); }
  else {
    outcome = res?.outcome ?? "accepted-narration";
    lines.push(t("EX2E.LiveSocialAccepted", { defender: d.defenderName }));
    if (outcome === "accepted-ablation") lines.push(t("EX2E.LiveSocialAblation", { intimacy: res.erodedIntimacyName, after: res.ablationDamageAfter }));
    if (outcome === "accepted-eroded")   lines.push(res.intimacyDeletedOnErode
      ? t("EX2E.LiveSocialRemoved", { intimacy: res.erodedIntimacyName })
      : t("EX2E.LiveSocialEroded", { intimacy: res.erodedIntimacyName, before: res.erodedIntimacyStrengthBefore, after: res.erodedIntimacyStrengthAfter }));
  }
  if (r.isMotivationBreak && r.campaignAttemptCount) lines.push(t("EX2E.LiveSocialCampaignLine", { attempt: r.campaignAttemptCount }));
  const outcomeKey = SOCIAL_OUTCOME_KEY[outcome] ?? SOCIAL_OUTCOME_KEY["accepted-narration"];
  return {
    flowId, family: "attack", type: "social.result", audience,
    display: { title: t("EX2E.LiveSocialResultTitle", { outcome: t(outcomeKey) }), lines, icon: ICON_SOCIAL },
    payload: { outcome, undo: { kind: "social", record: socialUndoRecord(r) } },
  };
}

/** A plain toast for a social flow (cancelled, retry cap, missing, timed out, failed). */
export function socialNoticeFields(key, data, { flowId, audience, t }) {
  return {
    flowId, family: "attack", type: "social.notice", audience,
    display: { title: data ? t(key, data) : t(key), lines: [], icon: ICON_SOCIAL },
    payload: {},
  };
}

// ── NPC quick attack and Oath botch toasts (Phase 15, batch A) ──

/**
 * Result toast for an NPC quick attack. The roll only REPORTS the final damage (it does not apply
 * it), so there is no Undo. `d` carries the same values as `buildNpcAttackHtml`.
 */
export function npcAttackResultFields(d, { audience, t }) {
  const poolLine = d.woundPenalty
    ? t("EX2E.LiveNpcAttackRollWound", { pool: d.pool, penalty: d.woundPenalty, successes: d.successes })
    : t("EX2E.LiveNpcAttackRoll", { pool: d.pool, successes: d.successes });
  let outcome;
  if (!d.hit) outcome = t("EX2E.Miss");
  else if (d.hardnessStops) outcome = t("EX2E.NpcAttackStopped", { raw: d.rawPool, type: d.dmgType, hardness: d.targetHardness });
  else outcome = t("EX2E.NpcAttackDamage", { raw: d.rawPool, type: d.dmgType, soak: d.targetSoak, final: d.finalDamage });
  return {
    family: "attack", type: "npc.attack", audience,
    display: {
      title: d.attackName,
      lines: [
        t("EX2E.LiveNpcAttackWho", { actor: d.actorName, target: d.targetName }),
        poolLine,
        t("EX2E.LiveNpcAttackDV", { dv: d.targetDV }),
        outcome,
      ],
      icon: ICON_ATTACK,
    },
    payload: { hit: !!d.hit, finalDamage: d.finalDamage ?? 0 },
  };
}

/**
 * Result toast for a mass combat attack (unit vs unit, hero vs unit, unit vs hero). `d` is the state
 * `rollMassCombatAttack` / `rollHeroAttacksUnit` hand to templates/chat/mass-combat-result.hbs. The damage
 * is already applied by the roll, so the toast carries no Undo.
 */
export function massAttackResultFields(d, { audience, t }) {
  const kind = d.heroAttacker ? "EX2E.HeroAttacksUnit" : d.heroDefender ? "EX2E.UnitAttacksHero" : "EX2E.MassCombatAttack";
  const against = d.heroAttacker
    ? `${t(d.ranged ? "EX2E.UnitDodgeDV" : "EX2E.UnitParryDV")} ${d.defenderDV}`
    : d.heroDefender ? `${t("EX2E.DV")} ${d.defenderDV}` : `${t("EX2E.Drill")} ${d.defenderDrill}`;
  const lines = [
    t(kind),
    t("EX2E.LiveMassAttackRoll", { pool: d.attackPool, successes: d.attackSuccesses, effective: d.effectiveSuccesses, against }),
    t(d.hit ? "EX2E.MassCombatHit" : "EX2E.MassCombatMiss"),
  ];
  if (d.hit) {
    lines.push(t("EX2E.LiveMassAttackNetDamage", { damage: d.netDamage }));
    if (!d.heroDefender) {
      lines.push(t("EX2E.LiveMassAttackHealth", { before: d.healthBefore, after: d.healthAfter }));
      lines.push(t("EX2E.LiveMassAttackMagnitude", { before: d.magBefore, after: d.magAfterRout }));
      if (d.magLostToDamage) {
        lines.push(d.routHolds
          ? t("EX2E.LiveMassAttackRoutHolds", { successes: d.routSuccesses, difficulty: d.routDiff })
          : t("EX2E.LiveMassAttackRouted", { name: d.defenderName, successes: d.routSuccesses, difficulty: d.routDiff }));
      }
    }
  }
  if (d.defChokepoint && d.defChokepointLabel) lines.push(d.defChokepointLabel);
  return {
    family: "attack", type: "mass.attack", audience,
    display: { title: `${d.attackerName} → ${d.defenderName}`, lines, icon: "fa-solid fa-people-group" },
    payload: { hit: !!d.hit, netDamage: d.netDamage ?? 0 },
  };
}

/** Result toast for the GM's Oath Botch button (Oathbreaker's Curse). */
export function oathBotchFields({ actorName, descriptions, n }, { audience, t }) {
  return {
    family: "system", type: "oath.botch", audience,
    display: {
      title: t("EX2E.OathBotchCardTitle"),
      lines: [actorName, descriptions, t("EX2E.OathBotchCardBody", { n })],
      icon: "fa-solid fa-scale-unbalanced",
    },
    payload: { n },
  };
}
