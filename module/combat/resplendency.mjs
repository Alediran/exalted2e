import { ExaltedRoll } from "../rolls/exalted-roll.mjs";
import { presentCard, resplendencyActivationSpec, resplendentParadoxSpec } from "../live/declarations.mjs";
import { enrichedItemDescription } from "../helpers/localize-description.mjs";

/**
 * Activate a Resplendency: spend its parent destiny's Endurance, roll any
 * Paradox dice into the Sidereal's Paradox track, stamp a tracked AE for
 * stat-bonus powers, and post a chat card.
 * @returns {Promise<boolean>} true on success, false if aborted.
 */
export async function activateResplendency(resplendency, destiny) {
  const actor = destiny?.parent;
  if (!destiny || !actor) {
    ui.notifications.warn(game.i18n.localize("EX2E.ResplendencyNoParentDestiny"));
    return false;
  }
  if (destiny.system.ended) {
    ui.notifications.warn(game.i18n.localize("EX2E.ResplendencyDestinyEnded"));
    return false;
  }

  const cost = resplendency.system.enduranceCost ?? 0;
  const have = destiny.system.endurance?.value ?? 0;
  if (have < cost) {
    ui.notifications.warn(game.i18n.format("EX2E.ResplendencyNotEnoughEndurance", { need: cost, have }));
    return false;
  }

  // Spend Endurance. Reaching 0 fires the Phase 1 updateItem auto-end hook.
  await destiny.update({ "system.endurance.value": have - cost });

  // Paradox dice → Sidereal Paradox track.
  let paradoxGained = 0;
  const pdice = resplendency.system.paradoxDice ?? 0;
  if (pdice > 0) {
    const roll = await new ExaltedRoll({
      pool: pdice,
      actorName: actor.name,
      flavor: game.i18n.localize("EX2E.ResplendencyParadoxFlavor")
    }).evaluate();
    await roll.present({ actor, speaker: ChatMessage.getSpeaker({ actor }) });
    // Paradox is a straight consequence of the dice rolled — count raw successes,
    // never penalty-adjusted (no external penalty applies to a Paradox roll).
    paradoxGained = roll.rawSuccesses ?? roll.successes;
    if (paradoxGained > 0) {
      const cur = actor.system.splat?.sidereal?.paradox ?? 0;
      await actor.update({ "system.splat.sidereal.paradox": Math.min(10, cur + paradoxGained) });
    }
  }

  // Stat-bonus → tracked AE.
  if (resplendency.system.isStatBonus && (resplendency.system.changes ?? []).length) {
    await actor.createEmbeddedDocuments("ActiveEffect", [{
      name: resplendency.name,
      img: resplendency.img ?? "icons/svg/aura.svg",
      changes: resplendency.system.changes.map(c => ({ key: c.key, mode: c.mode, value: c.value })),
      transfer: false,
      flags: {
        exalted2e: {
          resplendencyEffect: { resplendencyId: resplendency.id, destinyId: destiny.id },
          gmOnlyRemoval: true
        }
      }
    }]);
  }

  // Chat card (or toast with ephemeralUi). The description is trusted HTML for the template block body.
  const college = game.i18n.localize(
    game.exalted2e.EX2E.siderealColleges?.[resplendency.system.college]?.labelKey
      ?? resplendency.system.college
  );
  const card = {
    actorName: actor.name,
    name: resplendency.name,
    college,
    enduranceSpent: cost,
    enduranceLeft: have - cost,
    paradoxGained,
    keyword: resplendency.system.keyword,
  };
  await presentCard(
    t => resplendencyActivationSpec(card, t),
    async () => {
      const description = await enrichedItemDescription(resplendency);
      const content = await foundry.applications.handlebars.renderTemplate(
        "systems/exalted2e/templates/chat/resplendency-activation.hbs",
        { ...card, description }
      );
      await ChatMessage.create({ content, speaker: ChatMessage.getSpeaker({ actor }) });
    }
  );
  return true;
}

/**
 * Apply Resplendent Paradox from the table: roll the given dice, add raw
 * successes to the Sidereal's Paradox track (clamped ≤10; the Pattern Bite
 * updateActor hook fires the bite + reset at 10), and post a chat card.
 * @param {Actor}    actor
 * @param {object}   opts
 * @param {number}   opts.dice           - dice to roll (0 → no-op)
 * @param {string[]} [opts.triggerLabels]- localized trigger label i18n KEYS for the card
 * @param {string}   [opts.identity]     - worn identity name, if any
 * @returns {Promise<number>} Paradox points gained
 */
export async function applyResplendentParadox(actor, { dice, triggerLabels = [], identity = "" } = {}) {
  if (!actor || !dice || dice <= 0) {
    ui.notifications.warn(game.i18n.localize("EX2E.RParadoxNoTriggers"));
    return 0;
  }

  const roll = await new ExaltedRoll({
    pool: dice,
    actorName: actor.name,
    flavor: game.i18n.localize("EX2E.ResplendentParadoxFlavor")
  }).evaluate();
  await roll.present({ actor, speaker: ChatMessage.getSpeaker({ actor }) });

  // Paradox counts raw successes (straight roll consequence; same as activation).
  const gained = roll.rawSuccesses ?? roll.successes;
  const cur    = actor.system.splat?.sidereal?.paradox ?? 0;
  const total  = Math.min(10, cur + gained);
  if (gained > 0) await actor.update({ "system.splat.sidereal.paradox": total });

  const card = {
    actorName:  actor.name,
    identity,
    triggerLabels,
    dice,
    gained,
    total,
    patternBite: total >= 10,
  };
  await presentCard(
    t => resplendentParadoxSpec(card, t),
    async () => {
      const content = await foundry.applications.handlebars.renderTemplate(
        "systems/exalted2e/templates/chat/resplendent-paradox.hbs", card
      );
      await ChatMessage.create({ content, speaker: ChatMessage.getSpeaker({ actor }) });
    }
  );
  return gained;
}
