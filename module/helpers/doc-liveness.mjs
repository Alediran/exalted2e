/**
 * Pure checks for "is this document still there?". No Foundry globals, so
 * Vitest can load it directly.
 *
 * Foundry runs the delete hooks (deleteCombat, deleteCombatant) after the
 * server has already deleted the document, and it does not wait for async hook
 * callbacks. Code in such a hook must not write to the deleted document or to
 * its children: the server rejects the request ("... does not exist in ...")
 * and Foundry shows an error toast.
 */

/**
 * True while the actor can still be written to.
 * A token actor (unlinked) lives on its token, so ask the token's collection.
 * @param {object|null} actor
 * @param {{ has: (id: string) => boolean }} worldActors  game.actors
 */
export function isActorLive(actor, worldActors) {
  if (!actor) return false;
  if (actor.isToken) {
    const token = actor.parent;
    return !!token && (token.collection?.has ? token.collection.has(token.id) : true);
  }
  return !!worldActors?.has?.(actor.id);
}

/**
 * True while the combatant and its combat still exist.
 * @param {object|null} combatant
 * @param {{ has: (id: string) => boolean }} worldCombats  game.combats
 */
export function isCombatantLive(combatant, worldCombats) {
  if (!combatant) return false;
  const combat = combatant.parent;
  if (!combat || !worldCombats?.has?.(combat.id)) return false;
  // A combatant removed from a live combat is gone from its collection.
  return combatant.collection?.has ? combatant.collection.has(combatant.id) : true;
}
