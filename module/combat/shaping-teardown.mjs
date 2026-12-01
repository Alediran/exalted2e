/**
 * Pure rules for tearing down an interrupted or aborted shaping sequence.
 * No Foundry globals, so Vitest can load it directly.
 *
 * Two things can already be gone when the teardown runs:
 *   - the combat (the deleteCombat hook runs after the server deleted it, so
 *     every write to its combatants is rejected with "does not exist in combats");
 *   - the actor (an actor deleted with, or just before, its combat).
 * A write to either one is rejected by the server and shows an error toast.
 */

/**
 * @param {object} p
 * @param {boolean} [p.combatDeleted=false]  the combat holding the combatant was deleted
 * @param {boolean} [p.actorLive=true]       the caster actor still exists
 * @returns {{ refund: boolean, tearDownAe: boolean, clearCombatantFlags: boolean, resetInitiative: boolean }}
 */
export function shapingTeardownPlan({ combatDeleted = false, actorLive = true } = {}) {
  return {
    refund:              !!actorLive,   // motes and willpower go back to the actor
    tearDownAe:          !!actorLive,   // the sticky DV effect lives on the actor
    clearCombatantFlags: !combatDeleted,
    resetInitiative:     !combatDeleted,
  };
}

// The liveness checks are shared with other delete hooks (see doc-liveness.mjs).
export { isActorLive } from "../helpers/doc-liveness.mjs";
