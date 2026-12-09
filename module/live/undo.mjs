// module/live/undo.mjs
// Foundry-only. Runs the undo for an event and tells every client it happened.

import { reverseCharmRecord } from "../documents/charm-reversal.mjs";

/** True when this user may run the undo: a GM, or an owner of the actor the undo writes to. */
export function canUndo(undo) {
  if (!undo) return false;
  if (game.user.isGM) return true;
  const id = undo.kind === "damage" ? undo.targetId : undo.record?.actorId;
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
  const audience = live.audienceForActors(
    [game.actors.get(entry.undo.kind === "damage" ? entry.undo.targetId : entry.undo.record.actorId)]);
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
