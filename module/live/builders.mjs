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
    payload: { charmId: entry.charmId, ledger: entry.ledger ?? {} },
  };
}

/** Event fields for a batch of charms that fired together. */
export function combinedActivationFields(entries, { audience, t, title, actorName = "" }) {
  const lines = [];
  if (actorName) lines.push(actorName);
  for (const e of entries) lines.push(`${e.charmName}: ${costText(e.ledger, t)}`);
  return {
    family: "charm",
    type: "charm.combined",
    audience,
    display: { title, lines, icon: "fa-solid fa-wand-magic-sparkles" },
    payload: { charmIds: entries.map(e => e.charmId) },
  };
}
