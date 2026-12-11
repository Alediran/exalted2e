// module/live/button-card-handlers.mjs
// Foundry-only handlers for the ephemeral button card steps (DB flux, Gremlin Syndrome, Blasphemy, Exhaustion, Flurry). Each runs on
// the client of whoever answered the prompt. Flux and Gremlin prompts go to GMs only (the same people who may
// press those card buttons today), and write only things a GM may write. The Flurry prompt goes to the actor's
// owners and GMs, and the attack is rolled by the answering user, as the chat button does.
// Every handler returns a JSON-safe value: { skipped }, { missing }, { expired } or { done, ... }.
// The work itself is shared with the chat-card buttons: _applyFluxDamage, convertGremlinTokens, fireFlurryAttack.

import { _applyFluxDamage } from "../hooks/actor-lifecycle.mjs";
import { convertGremlinTokens } from "../combat/gremlin-syndrome.mjs";
import { fireFlurryAttack } from "../combat/flurry-steps.mjs";
import { rollBlasphemySensing } from "../rolls/blasphemy.mjs";
import { rollExhaustion } from "../rolls/unit-action-roll.mjs";
import { postNotice } from "../helpers/notice-cards.mjs";
import { resolveCardActor } from "../helpers/card-state.mjs";

/** The actor, only when this answering user is a GM (the card buttons are GM-only). */
function gmActor(id) {
  if (!game.user?.isGM) return null;
  return resolveCardActor(id);
}

/** Apply Flux. `null` from the shared step means there was nothing to aim at, so the flow posts the card. */
export async function fluxHandler({ event, choice }) {
  if (choice !== "apply") return { skipped: true };
  const { actorId, tier } = event.payload.stepInput;
  const actor = gmActor(actorId);
  if (!actor) return { missing: true };
  const count = await _applyFluxDamage(actor, tier);
  return count === null || count === undefined ? { missing: true } : { done: true, count };
}

/** Convert to Antagonist: every active token of the actor becomes Hostile. */
export async function gremlinHandler({ event, choice }) {
  if (choice !== "convert") return { skipped: true };
  const actor = gmActor(event.payload.stepInput.actorId);
  if (!actor) return { missing: true };
  const tokens = await convertGremlinTokens(actor);
  await postNotice("gremlinConverted", { name: actor.name }, { actor });
  return { done: true, tokens };
}

/** Blasphemy alert: roll Perception + Occult for every Celestial Exalted in the scene. GM only, like the card button. */
export async function blasphemyHandler({ event, choice }) {
  if (choice !== "roll") return { skipped: true };
  if (!game.user?.isGM) return { missing: true };
  const { infernalId, essence } = event.payload.stepInput;
  await rollBlasphemySensing(infernalId, Number(essence) || 1);
  return { done: true };
}

/**
 * Roll Exhaustion for a unit after a mass combat attack. Owners and GMs are prompted; the answering user must
 * own the unit, as the card button requires. The roll posts its own unit action toast.
 */
export async function exhaustionHandler({ event, choice }) {
  if (choice !== "roll") return { skipped: true };
  const { actorId, charged } = event.payload.stepInput;
  const actor = resolveCardActor(actorId);
  if (!actor) return { missing: true };
  if (!actor.isOwner) {
    ui.notifications.warn(game.i18n.localize("EX2E.NotOwner"));
    return { missing: true };
  }
  await rollExhaustion(actor, { charged: !!charged });
  return { done: true };
}

/** One Flurry attack. The choice id is the action's index in the declared list. */
export async function flurryHandler({ event, choice }) {
  const { actorId, attacks } = event.payload.stepInput;
  const attack = (attacks ?? []).find(a => String(a.index) === String(choice));
  if (!attack) return { skipped: true };
  const actor = resolveCardActor(actorId);
  if (!actor) return { missing: true };
  if (!actor.isOwner) {
    ui.notifications.warn(game.i18n.localize("EX2E.NotOwner"));
    return { missing: true };
  }
  // The flurry flag is cleared when the turn moves on. Past that point the attacks carry no flurry penalty.
  const combatant = game.combat?.combatants?.find(c => c.actorId === actor.id);
  if (!combatant?.flags?.exalted2e?.flurry) return { expired: true };
  const fired = await fireFlurryAttack(actor, attack.weaponId, attack.modeIndex);
  return { done: true, index: attack.index, fired: !!fired };
}
