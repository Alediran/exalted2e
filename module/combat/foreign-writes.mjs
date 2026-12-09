// module/combat/foreign-writes.mjs
// A player who answers an ephemeral step can only update actors they own. A few writes in the attack
// chain land on another actor (the attacker's mote recovery on a hit, allies, charm effects on a target).
// Those go through the active GM, the same way addOnslaught does. Pure: Foundry comes in as arguments.

const POOLS = new Set(["personal", "peripheral"]);
const EVENTS = new Set(["onAttackSuccess", "onDamageReceived", "onKill", "onAllyAttacked"]);
const amountOk = n => Number.isFinite(n) && n >= 0;

/** Ops the GM runs on request. Each returns false (not run) when the arguments are bad. */
export const ACTOR_OPS = {
  fireRecoveryEvent: async (actor, a, { resolveActor }) => {
    if (!EVENTS.has(a.event)) return false;
    const target = a.targetKey ? resolveActor(a.targetKey) : null;
    await actor._fireRecoveryEvent(a.event, target, Number(a.damageLevels) || 0);
    return true;
  },
  recoverMotes: async (actor, a) => {
    if (!amountOk(a.amount) || !POOLS.has(a.pool)) return false;
    await actor.recoverMotes(a.amount, a.pool);
    return true;
  },
  addOverdriveMotes: async (actor, a) => {
    if (!amountOk(a.amount)) return false;
    await actor.addOverdriveMotes(a.amount);
    return true;
  },
  receiveWillpower: async (actor, a) => {
    if (!amountOk(a.amount)) return false;
    await actor.receiveWillpower(a.amount);
    return true;
  },
  healDamage: async (actor, a) => {
    if (!amountOk(a.amount)) return false;
    await actor.healDamage(a.amount);
    return true;
  },
  applyCharmTargetEffect: async (actor, a) => {
    if (!a.effect || typeof a.effect !== "object") return false;
    await actor.applyCharmTargetEffect(a.effect);
    return true;
  },
  createEffects: async (actor, a) => {
    if (!Array.isArray(a.effects) || !a.effects.length) return false;
    await actor.createEmbeddedDocuments("ActiveEffect", a.effects);
    return true;
  },
};

/** True when the user cannot update this actor. A stand-in without isOwner counts as local. */
export const isForeignActor = actor => actor?.isOwner === false;

/**
 * Run `local()` when the actor is ours, else ask the active GM to run `op`.
 * @returns the result of local(), or null when relayed or skipped
 */
export async function runOnOwner({ actor, actorKey, op, args, local, activeGM, emit, warn }) {
  if (!isForeignActor(actor)) return local();
  if (!activeGM) { warn?.(); return null; }
  emit({ action: "actorOp", op, actorKey, args, targetGmId: activeGM.id });
  return null;
}

/** GM side. `resolveActor(key)` finds a world actor or an unlinked token actor. */
export async function handleActorOpRequest(payload, { resolveActor }) {
  const fn = Object.hasOwn(ACTOR_OPS, payload?.op) ? ACTOR_OPS[payload.op] : null;
  if (!fn) return false;
  const actor = resolveActor(payload.actorKey);
  if (!actor) return false;
  return fn(actor, payload.args ?? {}, { resolveActor });
}
