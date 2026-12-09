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

/** Writes the controller may ask the GM to make on the held combatant. */
export const COMBATANT_OPS = {
  setInitiative: async (combatant, a) => {
    if (!Number.isFinite(a.value)) return false;
    await combatant.update({ initiative: a.value });
    return true;
  },
  clearClinch: async combatant => {
    await combatant.unsetFlag("exalted2e", "clinch");
    return true;
  },
};

/**
 * Run `local()` when the user may update the combatant, else ask the active GM to run `op`.
 * A stand-in without canUserModify counts as local.
 * @returns the result of local(), or null when relayed or skipped
 */
export async function runCombatantOp({ user, activeGM, combatant, op, args, local, emit, warn }) {
  const foreign = typeof combatant?.canUserModify === "function" && !combatant.canUserModify(user, "update");
  if (!foreign) return local();
  if (!activeGM) { warn?.(); return null; }
  emit({ action: "combatantOp", combatantId: combatant.id, op, args, targetGmId: activeGM.id });
  return null;
}

/** GM side. `findCombatant(id)` looks the combatant up across combats. */
export async function handleCombatantOpRequest(payload, { findCombatant }) {
  const fn = Object.hasOwn(COMBATANT_OPS, payload?.op) ? COMBATANT_OPS[payload.op] : null;
  if (!fn) return false;
  const combatant = findCombatant(payload.combatantId);
  if (!combatant) return false;
  return fn(combatant, payload.args ?? {});
}
