// module/live/declarations.mjs
// Phase 10, Batch B: declaration, summon and lifecycle cards that have no buttons.
// Pure spec composers (`t(key, data?)` is passed in) plus one shared event builder.
// Only gate.mjs is imported, and it reads Foundry globals at call time, so Vitest can load this file.
import { presentOrLegacy, liveAudienceAll, liveFormat } from "./gate.mjs";

/**
 * Event fields for one declaration-style card. Family is always "system".
 * @param {{ type: string, title: string, lines?: string[], icon?: string, state?: string|null, payload?: object }} spec
 * @param {{ audience: string[] }} ctx
 */
export function declarationFields(spec, { audience }) {
  return {
    family: spec.family ?? "system", type: spec.type, audience,
    display: { title: spec.title, lines: (spec.lines ?? []).filter(Boolean), icon: spec.icon ?? "" },
    payload: { state: spec.state ?? null, ...(spec.payload ?? {}) },
  };
}

/**
 * Setting off: run `legacy` (the old chat card) and return its value. Setting on: toast + log entry
 * for every connected user (these cards were public chat cards), return null.
 * @param {(t: Function) => object} buildSpec  lazy; gets the localizer
 * @param {() => Promise<any>} legacy
 * @param {{ beforeEmit?: Function }} [opts]
 */
export function presentCard(buildSpec, legacy, opts) {
  return presentOrLegacy(
    () => declarationFields(buildSpec(liveFormat), { audience: liveAudienceAll() }),
    legacy,
    opts,
  );
}

const kv = (label, value) => `${label}: ${value}`;

/** Action declared (and aborted) card. */
export function actionDeclaredSpec({ actorName, label, speed, dvPenalty }, t) {
  return {
    type: "declaration.action", icon: "fa-solid fa-hourglass-half",
    title: label,
    lines: [
      `${actorName} · ${t("EX2E.ActionDeclared")}`,
      kv(t("EX2E.Speed"), speed),
      dvPenalty ? kv(t("EX2E.DvPenalty"), `−${dvPenalty}`) : "",
    ],
    payload: { speed, dvPenalty: dvPenalty ?? 0 },
  };
}

/** Lunar shapeshift card. */
export function shapeshiftSpec({ actorName, isDBT, toLabel, targetName, cost }, t) {
  return {
    type: "declaration.shapeshift", icon: "fa-solid fa-paw",
    title: t("EX2E.ShapeshiftCardTitle"),
    lines: [
      isDBT ? `${actorName} ${t("EX2E.ShapeshiftCardDBT")}` : kv(toLabel, targetName),
      kv(t("EX2E.Cost"), `${cost}m`),
    ],
    payload: { cost },
  };
}

/** Coordinated attack card. */
export function coordinationSpec({ coordinatorName, targetName, pool, successes, difficulty, dvReduction, tick, success, failLabel }, t) {
  const lines = [
    coordinatorName,
    kv(t("EX2E.Pool"), `${pool}d10`),
    kv(t("EX2E.CoordinationDifficulty"), difficulty),
  ];
  if (success) {
    lines.push(kv(t("EX2E.Target"), targetName));
    lines.push(`${successes} ${t("EX2E.Successes")}`);
    if (dvReduction) lines.push(t("EX2E.CoordinationDVReduction", { amount: dvReduction, tick }));
  } else {
    lines.push(failLabel);
  }
  return {
    type: "declaration.coordination", icon: "fa-solid fa-people-group",
    title: t("EX2E.CoordinatedAttack"), lines, state: success ? "success" : "failure",
    payload: { success: !!success, successes, difficulty },
  };
}

/** Demon summoning result. `bound` / `botched` are the outcome flags. */
export function demonSummonSpec({ actorName, spellName, demonName, circleLabel, pool, successes, difficulty, outcomeText, bound, botched }, t) {
  return {
    type: "declaration.demonSummon", icon: "fa-solid fa-fire-flame-curved",
    title: spellName || t("EX2E.DemonSummonSetupTitle"),
    lines: [
      actorName,
      kv(t("EX2E.DemonSummonDemonName"), demonName),
      kv(t("EX2E.DemonSummonCircle"), circleLabel),
      kv(t("EX2E.Pool"), pool),
      kv(t("EX2E.Successes"), `${successes} / ${difficulty}`),
      bound ? t("EX2E.CardBound") : botched ? t("EX2E.CardBotch") : t("EX2E.CardNotBound"),
      outcomeText,
    ],
    state: bound ? "success" : botched ? "botch" : "failure",
    payload: { bound: !!bound, botched: !!botched },
  };
}

/** Ghost summoning result. `outcome` is "caster" (bound) or "ghost". */
export function ghostSummonSpec({ actorName, spellName, ghostName, outcomeText, outcome, totalRounds }, t) {
  const bound = outcome === "caster";
  return {
    type: "declaration.ghostSummon", icon: "fa-solid fa-ghost",
    title: spellName || t("EX2E.GhostSummonSetupTitle"),
    lines: [
      actorName,
      kv(t("EX2E.GhostSummonGhostName"), ghostName),
      kv(t("EX2E.CardRounds"), totalRounds),
      bound ? t("EX2E.CardBound") : t("EX2E.CardNotBound"),
      outcomeText,
    ],
    state: bound ? "success" : "failure",
    payload: { bound },
  };
}

/** A title, an optional subtitle, result lines and an optional warning (manse and affliction cards). */
export function titledLinesSpec(type, { title, subtitle = "", lines = [], warning = "", icon = "" }) {
  return {
    type, icon, title,
    lines: [subtitle, ...lines, warning],
    state: warning ? "warning" : null,
  };
}

/** Stunt reward card. rewards = [{ stunt, motes, willpower }]. */
export function stuntRewardSpec({ actorName, rewards = [], wastedMotes = 0, wastedWillpower = 0 }, t) {
  const lines = [actorName];
  for (const r of rewards) lines.push(t("EX2E.StuntRewardLine", { stunt: r.stunt, motes: r.motes, wp: r.willpower }));
  if (wastedMotes > 0) lines.push(kv(t("EX2E.StuntRewardMotes"), t("EX2E.StuntRewardWasted", { n: wastedMotes })));
  if (wastedWillpower > 0) lines.push(kv(t("EX2E.StuntRewardWillpower"), t("EX2E.StuntRewardWasted", { n: wastedWillpower })));
  return { type: "declaration.stuntReward", icon: "fa-solid fa-masks-theater", title: t("EX2E.StuntRewardCardTitle"), lines };
}

/** Mass Guard card. */
export function massGuardSpec({ names = [] }, t) {
  return {
    type: "declaration.massGuard", icon: "fa-solid fa-shield",
    title: t("EX2E.MassGuardCardTitle"), lines: [names.join(", ")], payload: { names: [...names] },
  };
}

/** Sacred oath sanctified card. */
export function oathSanctifiedSpec({ actorName, targetNames, description = "" }, t) {
  return {
    type: "declaration.oathSanctified", icon: "fa-solid fa-scale-balanced",
    title: t("EX2E.OathSanctifiedTitle"),
    lines: [t("EX2E.OathSanctifiedBody", { actor: actorName, targets: targetNames }), description],
  };
}

/** Abyssal Resonance eruption card. */
export function resonanceEruptionSpec({ actorName, essenceLevel }, t) {
  return {
    type: "declaration.resonanceEruption", icon: "fa-solid fa-skull",
    title: t("EX2E.ResonanceEruption"),
    lines: [actorName, kv(t("EX2E.EruptionEssenceLevel"), essenceLevel)],
    state: "warning", payload: { essenceLevel },
  };
}

/** Resplendency activation card. The long description stays on the item. */
export function resplendencyActivationSpec({ actorName, name, college, keyword, enduranceSpent, enduranceLeft, paradoxGained }, t) {
  return {
    type: "declaration.resplendency", icon: "fa-solid fa-star",
    title: name,
    lines: [
      `${actorName} · ${t("EX2E.ResplendencyActivateChat")}`,
      [college, keyword].filter(Boolean).join(" · "),
      kv(t("EX2E.ResplendencyEnduranceSpent"), enduranceSpent),
      kv(t("EX2E.ResplendencyEnduranceLeft"), enduranceLeft),
      paradoxGained ? kv(t("EX2E.ResplendencyParadoxGained"), paradoxGained) : "",
    ],
  };
}

/** Resplendent Paradox result card. triggerLabels are i18n keys. */
export function resplendentParadoxSpec({ actorName, identity = "", triggerLabels = [], dice, gained, total, patternBite }, t) {
  return {
    type: "declaration.resplendentParadox", icon: "fa-solid fa-hourglass-half",
    title: t("EX2E.ResplendentParadoxFlavor"),
    lines: [
      actorName,
      ...triggerLabels.map(k => t(k)),
      identity ? kv(t("EX2E.RParadoxAsIdentity"), identity) : "",
      kv(t("EX2E.RParadoxDiceRolled"), dice),
      kv(t("EX2E.RParadoxGained"), gained),
      kv(t("EX2E.Paradox"), `${total}/10`),
      patternBite ? t("EX2E.PatternBite") : "",
    ],
    state: patternBite ? "warning" : null,
    payload: { gained, total },
  };
}
