// module/rolls/attack-card.mjs
// Presentation of the attack card: render the template and post the ChatMessage.
// rollAttack builds the snapshot (attack-snapshot.mjs) and hands it to postAttackCard.

import { computeAttackOutcome } from "./attack-math.mjs";

/**
 * Render the attack card HTML for a snapshot. Used for the first post and for every
 * re-render after a defense, reroll or damage step.
 * @param {object} attack  snapshot (flags.exalted2e.attack)
 * @returns {Promise<string>}
 */
export async function renderAttackCardContent(attack) {
  const data = computeAttackOutcome(attack);
  return foundry.applications.handlebars.renderTemplate(
    "systems/exalted2e/templates/chat/attack-result.hbs",
    data
  );
}

/**
 * Post the attack card as a ChatMessage.
 * @param {{ actor: Actor, attack: object, result: ExaltedRollResult }} args
 * @returns {Promise<ChatMessage>}
 */
export async function postAttackCard({ actor, attack, result }) {
  const content = await renderAttackCardContent(attack);
  return ChatMessage.create({
    content,
    rolls:   [result.foundryRoll],
    sound:   CONFIG.sounds.dice,
    speaker: ChatMessage.getSpeaker({ actor }),
    flags:   { exalted2e: { attack } }
  });
}
