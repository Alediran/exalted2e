// module/live/mass-results.mjs
// Phase 10, Batch C: unit action result cards and the mass combat action card, as toasts.
// Pure spec composers (`t(key, data?)` is passed in). Reuses the Batch B event builder.
// The mass-combat-result card (attack rolls) is NOT here: it carries Roll Exhaustion buttons.
import { presentCard } from "./declarations.mjs";

const kv = (label, value) => `${label}: ${value}`;
const cap = s => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "");

const ACTION_LABELS = {
  charge: "EX2E.ActionCharge",
  "change-formation": "EX2E.ActionChangeFormation",
  disengage: "EX2E.ActionDisengage",
  split: "EX2E.ActionSplitUnit",
  merge: "EX2E.ActionMergeUnits",
  rally: "EX2E.ActionRally",
  exhaustion: "EX2E.RollExhaustion",
  signal: "EX2E.ActionSignal",
  turn: "EX2E.ActionTurn",
};

// [success banner, failure banner] per action
const OUTCOMES = {
  charge: ["EX2E.ChargeSuccess", "EX2E.ChargeFail"],
  "change-formation": ["EX2E.FormationChanged", "EX2E.FormationChangeFailed"],
  disengage: ["EX2E.DisengageSuccess", "EX2E.DisengageFailed"],
  split: ["EX2E.SplitSuccess", "EX2E.SplitHesitates"],
  merge: ["EX2E.MergeSuccess", "EX2E.MergeFail"],
  rally: ["EX2E.RallySuccess", "EX2E.RallyFailed"],
  exhaustion: ["EX2E.ExhaustionSuccess", "EX2E.ExhaustionFailed"],
  turn: ["EX2E.TurnSuccess", "EX2E.TurnFailed"],
};

/**
 * Spec for one unit action result. `state` is the object the legacy card renders
 * (templates/chat/unit-action-result.hbs), so the same data feeds both paths.
 */
export function unitActionSpec(state, t) {
  const s = state ?? {};
  const key = s.actionKey;
  const base = { type: "declaration.unitAction", icon: "fa-solid fa-flag", payload: { actionKey: key, success: !!s.success } };

  if (key === "disband") {
    return {
      ...base,
      title: s.attackerName,
      lines: [t("EX2E.UnitDisbandedBanner"), kv(t("EX2E.Magnitude"), 0)],
      state: "botch",
    };
  }

  const lines = [s.attackerName];
  if (key === "signal") {
    lines.push(s.signalText);
    return { ...base, title: t(ACTION_LABELS.signal), lines };
  }

  lines.push(`${kv(t("EX2E.Pool"), s.pool)} · ${kv(t("EX2E.Successes"), s.successes)} · ${kv(t("EX2E.Difficulty"), s.difficulty)}`);
  if (key === "merge" && s.targetDiceDetails) {
    lines.push(`${s.defenderName} ${kv(t("EX2E.Pool"), s.targetPool)} · ${kv(t("EX2E.Successes"), s.targetSuccesses)}`);
  }

  const [okKey, failKey] = OUTCOMES[key] ?? [];
  if (okKey) lines.push(t(s.success ? okKey : failKey));

  if (s.success) {
    if (key === "charge" && s.enduranceCost) lines.push(kv(t("EX2E.Endurance"), `${s.enduranceBefore} → ${s.enduranceAfter}`));
    else if (key === "change-formation") lines.push(kv(t("EX2E.Formation"), t(`EX2E.Formation${cap(s.newFormation)}`)));
    else if (key === "disengage") lines.push(kv(t("EX2E.Target"), s.defenderName));
    else if (key === "split") {
      lines.push(`${s.attackerName}: ${t("EX2E.Magnitude")} ${s.parentMagAfter}`);
      lines.push(`${s.newUnitName}: ${t("EX2E.NewUnitMagnitude")} ${s.newUnitMag}`);
    } else if (key === "merge") lines.push(kv(t("EX2E.ResultingMagnitude"), s.resultMagnitude));
    else if (key === "rally") {
      if (s.subEffect === "organisation") lines.push(kv(t("EX2E.Relays"), `${s.relaysBefore} → ${s.relaysAfter}`));
      else if (s.subEffect === "numbers") lines.push(kv(t("EX2E.Magnitude"), `${s.magnitudeBefore} → ${s.magnitudeAfter}`));
      else lines.push(kv(t("EX2E.Endurance"), `${s.enduranceBefore} → ${s.enduranceAfter}`));
      if (s.hesitationCleared) lines.push(t("EX2E.RallyHesitationCleared"));
    } else if (key === "exhaustion") lines.push(kv(t("EX2E.Endurance"), s.enduranceBefore));
  } else {
    if (key === "split" || key === "merge") lines.push(t("EX2E.UnitHesitates"));
    if (key === "exhaustion") {
      if (s.nowFatigued) lines.push(t("EX2E.ExhaustionFatigued"));
      lines.push(kv(t("EX2E.Endurance"), `${s.enduranceBefore} → ${s.enduranceAfter}`));
    }
  }

  const warn = !s.success && (key === "split" || key === "merge" || (key === "exhaustion" && s.nowFatigued));
  return {
    ...base,
    title: t(ACTION_LABELS[key] ?? "EX2E.Unit"),
    lines,
    state: s.success ? "success" : warn ? "warning" : "failure",
  };
}

/** Mass combat action card (MassCombatActionDialog). `card` is the object buildMassCombatActionHtml takes. */
export function massActionSpec({ unitName, actionLabel, success = false, outcome = "", summary = "", formationLabel = "" }) {
  return {
    type: "declaration.massAction", icon: "fa-solid fa-people-group",
    title: actionLabel,
    lines: [
      unitName,
      outcome,
      [summary, formationLabel ? `→ ${formationLabel}` : ""].filter(Boolean).join(" "),
    ],
    state: outcome ? (success ? "success" : "failure") : null,
    payload: { success: !!success },
  };
}

/** Thin wrapper for the unit action sites: toast when ephemeral, else run `legacy` (the chat card). */
export const presentUnitAction = (state, legacy) => presentCard(t => unitActionSpec(state, t), legacy);

/** Thin wrapper for the mass combat action card. */
export const presentMassAction = (card, legacy) => presentCard(() => massActionSpec(card), legacy);

/**
 * The units that get a Roll Exhaustion prompt after a mass combat attack toast: the attacking unit (carries
 * `charged`) and the defending unit, each only when it is a unit and still exists. `state` is the attack state
 * of templates/chat/mass-combat-result.hbs.
 * @param {(id: string) => Actor|null} resolve  finds the actor behind a card key id (resolveCardActor)
 * @returns {{ actor: Actor, actorId: string, charged: boolean }[]}
 */
export function massExhaustionUnits(state, attackerActor, defenderActor, resolve) {
  const units = [];
  if (state.attackerIsUnit) units.push({ actor: attackerActor, actorId: state.attackerActorId, charged: !!state.attackerCharged });
  if (state.defenderIsUnit) units.push({ actor: defenderActor, actorId: state.defenderActorId, charged: false });
  return units.filter(u => u.actor && resolve(u.actorId));
}
