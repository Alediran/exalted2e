/**
 * Inline chat cards built in JS (Phase 3). Pure: no Foundry globals. Every
 * builder takes RAW values (never pre-escaped) and an `i18n` object with
 * `localize(key)` and `format(key, data)` (game.i18n in the game, a stand-in
 * in Vitest). Trusted HTML is only accepted where a parameter says so.
 * Spec: docs/superpowers/specs/2026-11-27-chat-card-design-system-design.md
 */
import { buildCardHtml, escapeHtml, itemCardFamily } from "./chat-card.mjs";

/** `.ex2e-card__note` line; the text is escaped. */
const note = text => `<div class="ex2e-card__note">${escapeHtml(text)}</div>`;

/** `.ex2e-card__kv` key / value row; both texts are escaped. */
const kv = (key, value) =>
  `<div class="ex2e-card__kv"><span>${escapeHtml(key)}</span><span>${escapeHtml(value)}</span></div>`;

/** Oath sanctified card (Eclipse oath binding). */
export function buildOathSanctifiedHtml({ actorName, targetNames, description }, i18n) {
  return buildCardHtml({
    family:   "charm",
    icon:     "fa-solid fa-scale-balanced",
    title:    i18n.localize("EX2E.OathSanctifiedTitle"),
    subtitle: i18n.format("EX2E.OathSanctifiedBody", { actor: actorName, targets: targetNames }),
    sections: description
      ? [{ label: i18n.localize("EX2E.OathDescription"), html: note(description) }]
      : [],
    cardClass: "ex2e-oath-card",
  });
}

/** Oathbreaker's Curse card (the GM clicked the Oath Botch button). */
export function buildOathBotchHtml({ actorName, descriptions, n }, i18n) {
  return buildCardHtml({
    family:   "roll",
    icon:     "fa-solid fa-scale-unbalanced",
    title:    i18n.localize("EX2E.OathBotchCardTitle"),
    subtitle: actorName,
    sections: [
      { label: i18n.localize("EX2E.OathDescription"), html: note(descriptions) },
      { html: note(i18n.format("EX2E.OathBotchCardBody", { n })) },
    ],
    banner:    { state: "botch", text: i18n.localize("EX2E.OathBotchBanner"), detail: `−${n}` },
    cardClass: "ex2e-oath-botch-card",
  });
}

/**
 * NPC quick attack card (ExaltedRoll.rollNpcAttack). `dmgType` is the letter
 * B / L / A. The hit / miss banner replaces the old inline colours.
 */
export function buildNpcAttackHtml({
  actorName, attackName, pool, woundPenalty = 0, successes, targetName, targetDV,
  hit, hardnessStops, rawPool, dmgType, targetHardness, targetSoak, finalDamage,
}, i18n) {
  const poolText = woundPenalty
    ? `${pool} (−${woundPenalty} ${i18n.localize("EX2E.WoundPenalty")})`
    : String(pool);
  const rows = kv(i18n.localize("EX2E.Pool"), poolText)
    + kv(i18n.localize("EX2E.Successes"), String(successes))
    + kv(i18n.localize("EX2E.Target"), `${targetName} — ${i18n.localize("EX2E.DV")} ${targetDV}`);

  let banner;
  if (hit) {
    const detail = hardnessStops
      ? i18n.format("EX2E.NpcAttackStopped", { raw: rawPool, type: dmgType, hardness: targetHardness })
      : i18n.format("EX2E.NpcAttackDamage",  { raw: rawPool, type: dmgType, soak: targetSoak, final: finalDamage });
    banner = { state: "success", text: i18n.localize("EX2E.Hit"), detail };
  } else {
    banner = { state: "failure", text: i18n.localize("EX2E.Miss") };
  }
  return buildCardHtml({
    family:    "combat",
    title:     attackName,
    subtitle:  actorName,
    sections:  [{ html: rows }],
    banner,
    cardClass: "ex2e-npc-attack-card",
  });
}

/**
 * An item sent to chat from the NPC sheet. `powersHtml` and `descriptionHtml`
 * are TRUSTED enriched HTML (TextEditor.enrichHTML output).
 */
export function buildItemChatHtml({
  itemName, itemImg, itemType, actorName, typeLabel, powersHtml, descriptionHtml,
}, i18n) {
  const sections = [];
  if (powersHtml) {
    sections.push({
      label: i18n.localize("EX2E.ItemCardPowers"),
      html:  `<div class="ex2e-card__description">${powersHtml}</div>`,
    });
  }
  if (descriptionHtml) {
    sections.push({ html: `<div class="ex2e-card__description">${descriptionHtml}</div>` });
  }
  return buildCardHtml({
    family:    itemCardFamily(itemType),
    img:       itemImg,
    title:     itemName,
    subtitle:  [actorName, typeLabel].filter(Boolean).join(" · "),
    sections,
    cardClass: "ex2e-item-card",
  });
}

/**
 * Mass combat action card (MassCombatActionDialog). With no roll there is no
 * banner. `outcome` is the already-localized outcome word, `summary` the
 * "N successes vs difficulty D" text, `formationLabel` the new formation name
 * (empty when none). The i18n object is not needed: the caller localizes.
 */
export function buildMassCombatActionHtml({
  unitName, actionLabel, success = false, outcome = "", summary = "", formationLabel = "",
}) {
  const banner = outcome
    ? {
        state:  success ? "success" : "failure",
        text:   outcome,
        detail: [summary, formationLabel ? `→ ${formationLabel}` : ""].filter(Boolean).join(" "),
      }
    : null;
  return buildCardHtml({
    family:    "combat",
    icon:      "fa-solid fa-people-group",
    title:     actionLabel,
    subtitle:  unitName,
    banner,
    cardClass: "mass-combat-action-card",
  });
}

/** One target's area-attack resist roll (hooks/chat-cards.mjs). */
export function buildAreaResistHtml({ targetName, successes, difficulty, passed }, i18n) {
  return buildCardHtml({
    family:   "combat",
    icon:     "fa-solid fa-shield-halved",
    title:    targetName,
    subtitle: i18n.format("EX2E.AreaResistLine", { successes, diff: difficulty }),
    banner:   {
      state: passed ? "success" : "failure",
      text:  i18n.localize(passed ? "EX2E.AreaResistPassed" : "EX2E.AreaResistFailed"),
    },
  });
}
