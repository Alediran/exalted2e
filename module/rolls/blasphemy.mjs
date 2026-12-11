import { ExaltedRoll } from "./exalted-roll.mjs";
import { postNotice } from "../helpers/notice-cards.mjs";
import { startButtonCardFlow } from "../live/button-card-start.mjs";

/**
 * Post a GM-whisper Blasphemy alert card to chat.
 * Called from activateCharm when an Infernal activates a Blasphemy charm.
 *
 * @param {ExaltedActor}  actor — the Infernal actor
 * @param {ExaltedItem}   charm — the activated charm item
 */
export async function postBlasphemyAlert(actor, charm) {
  const essence    = actor.system.essence?.value ?? 1;
  const difficulty = Math.max(1, 10 - essence);
  const sceneName  = canvas.scene?.name ?? "";
  // Ephemeral UI: a GM-only Roll Sensing / Skip prompt instead of the card. False means post the card.
  // No fallback: closing the prompt skips the sensing (the flow logs a notice), it does not post the card.
  const started = startButtonCardFlow({
    kind: "blasphemy", who: "gm", actor,
    data: {
      actorName: actor.name, infernalId: actor.id, infernalName: actor.name, essence, difficulty,
      charmName: charm.name, charmImg: charm.img, sceneName,
    },
  });
  if (started) return;
  const content    = await foundry.applications.handlebars.renderTemplate(
    "systems/exalted2e/templates/chat/blasphemy-alert.hbs",
    {
      infernalName: actor.name,
      essence,
      charmName:    charm.name,
      charmImg:     charm.img,
      sceneName,
      infernalId:   actor.id,
      difficulty,
    }
  );
  const gmIds = game.users.filter(u => u.isGM).map(u => u.id);
  await ChatMessage.create({
    content,
    speaker: ChatMessage.getSpeaker({ actor }),
    whisper: gmIds,
  });
}

/**
 * Fire Perception+Occult sensing rolls for Celestial Exalted in the current scene.
 * Called when the GM clicks "Roll Sensing" on a Blasphemy alert card.
 *
 * @param {string}  infernalId — id of the Infernal actor (excluded from rolls)
 * @param {number}  essence    — Infernal's Essence rating (determines difficulty)
 */
export async function rollBlasphemySensing(infernalId, essence) {
  const CELESTIAL_TYPES = new Set(["solar", "lunar", "sidereal", "abyssal"]);
  const difficulty      = Math.max(1, 10 - Number(essence));

  const celestials = (canvas.scene?.tokens?.contents ?? [])
    .map(t => t.actor)
    .filter(a => a?.type === "character"
      && CELESTIAL_TYPES.has(a.system?.exaltType)
      && a.id !== infernalId);

  if (!celestials.length) {
    await postNotice("blasphemyNoCelestials");
    return;
  }

  for (const actor of celestials) {
    const perVal    = actor.system.attributes?.perception?.value ?? 0;
    const occultVal = actor.system.abilities?.occult?.value      ?? 0;
    const pool      = perVal + occultVal;

    const result = await ExaltedRoll.rollPool(actor, {
      pool,
      flavor:   game.i18n.format("EX2E.BlasphemySensingFlavor", { difficulty }),
      category: "mental",
    });

    const success = result.successes >= difficulty;
    await postNotice(success ? "blasphemySensed" : "blasphemyUnaware", { name: actor.name }, { actor });
  }
}
