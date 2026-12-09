// module/rolls/clinch-relay.mjs
// Stamping a clinch writes the held combatant (flags, initiative) and its actor (restrain status).
// A player attacker cannot do that, so the write goes through the active GM, like addOnslaught.
// Pure: every Foundry call comes in through the arguments.

/** True when the user may do every write stampClinchState makes. */
export function canWriteClinch(user, controller, held) {
  const can = c => !!c?.canUserModify?.(user, "update");
  return can(controller) && can(held) && !!held?.actor?.isOwner;
}

/**
 * Stamp the clinch here when allowed, else ask the active GM to do it.
 * @returns {Promise<"local"|"relayed"|"skipped">}
 */
export async function stampClinchOrRelay({ user, activeGM, combat, controller, held, controlMargin, stamp, emit, warn }) {
  if (canWriteClinch(user, controller, held)) {
    await stamp(combat, controller, held, controlMargin);
    return "local";
  }
  if (!activeGM) { warn?.(); return "skipped"; }
  emit({
    action: "stampClinch",
    controllerCombatantId: controller.id,
    heldCombatantId: held.id,
    controlMargin,
    targetGmId: activeGM.id,
  });
  return "relayed";
}

/** GM side of the relay. `findCombatant(id)` looks the combatant up across combats. */
export async function handleStampClinchRequest(payload, { findCombatant, stamp }) {
  const controller = findCombatant(payload?.controllerCombatantId);
  const held = findCombatant(payload?.heldCombatantId);
  if (!controller || !held || !controller.parent || controller.parent.id !== held.parent?.id) return false;
  const margin = Number(payload.controlMargin);
  await stamp(controller.parent, controller, held, Number.isFinite(margin) ? margin : 0);
  return true;
}
