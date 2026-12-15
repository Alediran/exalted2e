import { ex2ePrompt } from "../apps/ex2e-dialog.mjs";
import { ExaltedRoll } from "../rolls/exalted-roll.mjs";
import { presentCard, demonSummonSpec } from "../live/declarations.mjs";
import { demonSummonOutcome } from "../helpers/summon-math.mjs";
import { formatBindingDuration } from "./summon-duration.mjs";

/**
 * Entry point called by _createSpellEffectAe when spellSubtype === "demon-summoning".
 * Shows a setup dialog, rolls binding, and posts a result chat card.
 */
export async function demonSummonFlow(actor, spell) {
  if (!actor) return;
  const setup = await _showDemonSetupDialog();
  if (!setup) return;

  const { demonName, circle, bonusDice } = setup;

  const cha    = actor.system.attributes?.charisma?.value ?? 0;
  const occult = actor.system.abilities?.occult?.value    ?? 0;
  const pool   = Math.max(1, cha + occult + bonusDice);

  // Difficulty scales with circle: 1→3, 2→5, 3→7
  const difficulty = circle === 1 ? 3 : circle === 2 ? 5 : 7;

  const result  = await new ExaltedRoll({ pool }).evaluate();
  // A botch is its own outcome: the demon arrives unbound and may be hostile.
  const outcome = demonSummonOutcome({ successes: result.successes, difficulty, isBotch: !!result.botch });

  const bindingDuration = outcome.state === "bound"
    ? formatBindingDuration({ unit: outcome.unit, count: circle }, game.i18n)
    : null;

  const circleLabel = game.i18n.localize(`EX2E.DemonSummonCircle${circle}`);
  const outcomeText = outcome.state === "bound"
    ? game.i18n.format("EX2E.DemonSummonResultBound",   { demon: demonName, duration: bindingDuration })
    : outcome.state === "botched"
      ? game.i18n.format("EX2E.DemonSummonResultBotched", { demon: demonName })
      : game.i18n.format("EX2E.DemonSummonResultFailed",  { demon: demonName });

  const card = {
    actorName:    actor.name,
    spellName:    spell?.name ?? "",
    demonName,
    circleLabel,
    pool,
    successes:    result.successes,
    difficulty,
    outcomeText,
    outcome:      outcome.state,
    bound:        outcome.state === "bound",
    botched:      outcome.state === "botched",
  };
  await presentCard(
    t => demonSummonSpec(card, t),
    async () => {
      const content = await foundry.applications.handlebars.renderTemplate(
        "systems/exalted2e/templates/chat/demon-summon-result.hbs", card
      );
      await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor }),
        content,
      });
    }
  );
}

async function _showDemonSetupDialog() {
  const content = `<div class="ex2e-stack">
<div class="ex2e-field">
  <label>${game.i18n.localize("EX2E.DemonSummonDemonName")}</label>
  <input type="text" name="demonName" value="">
</div>
<div class="ex2e-field">
  <label>${game.i18n.localize("EX2E.DemonSummonCircle")}</label>
  <select name="circle">
    <option value="1">${game.i18n.localize("EX2E.DemonSummonCircle1")}</option>
    <option value="2">${game.i18n.localize("EX2E.DemonSummonCircle2")}</option>
    <option value="3">${game.i18n.localize("EX2E.DemonSummonCircle3")}</option>
  </select>
</div>
<div class="ex2e-row">
  <label>${game.i18n.localize("EX2E.DemonSummonBonusDice")}</label>
  <input type="number" class="ex2e-input-xs" name="bonusDice" value="0" min="0" max="20">
</div>
</div>`;

  return ex2ePrompt({
    window: { title: game.i18n.localize("EX2E.DemonSummonSetupTitle") },
    content,
    ok: {
      label: game.i18n.localize("EX2E.Confirm"),
      callback: (_ev, button) => {
        const form = button.form;
        const demonName = form.elements.demonName?.value?.trim();
        if (!demonName) return null;
        return {
          demonName,
          circle:    parseInt(form.elements.circle?.value)    || 1,
          bonusDice: parseInt(form.elements.bonusDice?.value) || 0,
        };
      }
    }
  });
}
