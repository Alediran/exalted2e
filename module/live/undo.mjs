// module/live/undo.mjs
// Foundry-only. Runs the undo for an event and tells every client it happened.

import { reverseCharmRecord } from "../documents/charm-reversal.mjs";
import { reverseSpellCast } from "../documents/spell-reversal.mjs";
import { ex2eCan } from "../helpers/permissions.mjs";
import { undoActorId } from "./sorcery-cards.mjs";

/** True when this user may run the undo: a GM, or an owner of the actor the undo writes to. */
export function canUndo(undo) {
  if (!undo) return false;
  if (game.user.isGM) return true;
  // The Greater Sign effect is GM-only to remove (gmOnlyRemoval). Only a user who may remove protected effects can undo it.
  if (undo.kind === "sign" && !ex2eCan("protectedEffects")) return false;
  // A social undo writes to both sides (defender and attacker), so the user must own both.
  if (undo.kind === "social") {
    const owns = id => !!game.actors.get(id)?.testUserPermission(game.user, "OWNER");
    return owns(undo.record.defenderId) && owns(undo.record.attackerId);
  }
  const id = undoActorId(undo);
  const actor = id ? game.actors.get(id) : null;
  return !!actor?.testUserPermission(game.user, "OWNER");
}

async function runUndo(undo) {
  if (undo.kind === "charm") {
    const actor = undo.record.actorId ? game.actors.get(undo.record.actorId) : null;
    if (!actor) throw new Error("actor not found");
    await reverseCharmRecord(undo.record, actor);
    return { key: "EX2E.LiveUndoneCharm", data: {} };
  }
  if (undo.kind === "damage") {
    const target = game.actors.get(undo.targetId);
    if (!target) throw new Error("target not found");
    await target.update({ "system.health": undo.before });
    return { key: "EX2E.LiveUndoneDamage", data: { target: undo.targetName ?? target.name } };
  }
  if (undo.kind === "spell") {
    const actor = undo.record.actorId ? game.actors.get(undo.record.actorId) : null;
    if (!actor) throw new Error("actor not found");
    await reverseSpellCast(undo.record, actor);
    return { key: "EX2E.LiveUndoneSpell", data: {} };
  }
  if (undo.kind === "sign") {
    const actor = undo.record.actorId ? game.actors.get(undo.record.actorId) : null;
    const item = undo.record.itemId ? actor?.items.get(undo.record.itemId) : null;
    if (!actor || !item) throw new Error("actor or sign not found");
    // Same function the chat card Reverse button runs (through applyGreaterSignReverse).
    const { _reverseGreaterSignActivation } = await import("../sheets/actor/character-sheet.mjs");
    await _reverseGreaterSignActivation(actor, item);
    return { key: "EX2E.LiveUndoneSign", data: {} };
  }
  if (undo.kind === "social") {
    const { reverseSocialAttack } = await import("../combat/social-steps.mjs");
    await reverseSocialAttack(undo.record);
    return { key: "EX2E.LiveUndoneSocial", data: {} };
  }
  throw new Error(`unknown undo kind: ${undo.kind}`);
}

/**
 * @param {{ id: string, title: string, undo: object }} entry  a log entry
 * @param {{ live: object }} deps  the game.exalted2e.live facade
 */
export async function undoEvent(entry, { live }) {
  if (live.undone.isUndone(entry.id)) {
    ui.notifications.warn(game.i18n.localize("EX2E.LiveUndoAlready"));
    return false;
  }
  if (!canUndo(entry.undo)) {
    ui.notifications.warn(game.i18n.localize("EX2E.LiveUndoNotAllowed"));
    return false;
  }
  // Mark first, so a second click on this client cannot start a second undo.
  live.undone.mark(entry.id);
  let done;
  try {
    done = await runUndo(entry.undo);
  } catch (err) {
    console.error("exalted2e | live undo failed", err);
    ui.notifications.error(game.i18n.format("EX2E.LiveUndoFailed", { error: String(err?.message ?? err) }));
    return false;
  }
  const audience = live.audienceForActors([game.actors.get(undoActorId(entry.undo))]);
  // A Third Excellency undo must also reach the client that owns the attack flow, so the flow can rewind.
  const flow = entry.undo.flow ?? null;
  await live.emit({
    family: "undo", type: "undo.done",
    audience: [...new Set([...audience, game.user.id, ...(flow?.ownerId ? [flow.ownerId] : [])])],
    display: { title: game.i18n.format("EX2E.LiveUndone", { title: entry.title }), lines: [game.i18n.format(done.key, done.data)], icon: "fa-solid fa-rotate-left" },
    payload: { eventId: entry.id, ...(flow ? { flow } : {}) },
  });
  return true;
}
