// module/live/homing.mjs
// The "Homing re-attack" button on a missed attack. Same shape as undo.mjs. The first click on any
// client (decided by the active GM, see homing-claim.mjs) marks the entry used, tells every client, and starts the second attack.
// Vitest imports this file, so Foundry-only code is loaded inside the functions.

/**
 * True when this user may fire the re-attack: the entry has homing data, it was not used yet, and
 * the user is a GM or an owner of the attacker.
 * @param {{ id: string, homing?: object|null }} entry  a toast event or log entry
 * @param {{ user: object, actors: { get(id: string): any }, tracker?: { isUndone(id: string): boolean } }} deps
 */
export function canHoming(entry, { user, actors, tracker } = {}) {
  const homing = entry?.homing;
  if (!homing || !user) return false;
  if (tracker?.isUndone(entry.id)) return false;
  if (user.isGM) return true;
  const attacker = actors?.get?.(homing.attackerId);
  return !!attacker?.testUserPermission?.(user, "OWNER");
}

/**
 * @param {{ id: string, title?: string, homing: object }} entry
 * @param {{ live: object }} deps  the game.exalted2e.live facade
 */
export async function fireHoming(entry, { live }) {
  const user = game.user;
  const homing = entry.homing;
  if (live.homingUsed.isUndone(entry.id)) {
    ui.notifications.warn(game.i18n.localize("EX2E.LiveHomingUsed"));
    return false;
  }
  if (!canHoming(entry, { user, actors: game.actors })) {
    ui.notifications.warn(game.i18n.localize("EX2E.LiveUndoNotAllowed"));
    return false;
  }
  const attacker = game.actors.get(homing.attackerId);
  const target = game.actors.get(homing.targetId);
  if (!attacker || !target) {
    ui.notifications.error(game.i18n.format("EX2E.LiveUndoFailed", { error: "actor not found" }));
    return false;
  }
  // Two clients can click at once. The active GM grants the entry to the first request only.
  // With no GM, or no answer, the local tracker above is all there is.
  const granted = live.homingClaims ? await live.homingClaims.claim(entry.id) : true;
  if (!granted) {
    ui.notifications.warn(game.i18n.localize("EX2E.LiveHomingUsed"));
    return false;
  }
  // Mark before the re-attack starts, so a later click on this client is refused at once.
  live.homingUsed.mark(entry.id);
  const audience = live.audienceForActors([attacker, target]);
  await live.emit({
    family: "attack", type: "homing.done",
    audience: [...new Set([...audience, user.id])],
    display: { title: game.i18n.localize("EX2E.LiveHomingUsed"), lines: [], icon: "fa-solid fa-bullseye" },
    payload: { eventId: entry.id },
  });
  const { ExaltedRoll } = await import("../rolls/exalted-roll.mjs");
  await ExaltedRoll.rollAttack(attacker, homing.weaponId, {
    modeIndex: homing.modeIndex ?? 0, explicitTargetActor: target, isHomingReattack: true,
  });
  return true;
}
