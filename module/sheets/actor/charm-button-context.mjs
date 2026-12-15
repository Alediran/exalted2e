// module/sheets/actor/charm-button-context.mjs
// Builds the `charmButtonStates` map ({ charmId -> buttonState }) read by
// templates/actor/_partials/charm-row-controls.hbs. Shared by the character,
// Fair Folk and NPC sheets. Pure state lives in helpers/charm-button-state.mjs.
import { computeCharmButtonState, presentCharmButtonState } from "../../helpers/charm-button-state.mjs";
import { parseCostFormula } from "../../rolls/activation-ledger.mjs";
import { withMasteryCommitment } from "../../helpers/charm-commitment.mjs";

/** Motes the actor could spend right now, or null when the pools are unknown. */
export function availableMotesOf(actor) {
  const m = actor?.system?.motes;
  if (!m) return null;
  if (actor.type === "npc") return typeof m.value === "number" ? m.value : null;
  if (!m.personal || !m.peripheral) return null;
  return (Number(m.peripheral.overdrive) || 0) + (Number(m.personal.value) || 0) + (Number(m.peripheral.value) || 0);
}

/**
 * @param {Actor} actor
 * @param {Item[]} charms  charm items to compute (any order)
 * @returns {Record<string, object>}
 */
export function buildCharmButtonStates(actor, charms) {
  const out = {};
  const i18n = {
    localize: (k) => game.i18n.localize(k),
    format:   (k, d) => game.i18n.format(k, d)
  };
  const availableMotes = availableMotesOf(actor);
  const combat    = game.combat;
  const inCombat  = !!combat?.started;
  const isTurn    = combat?.combatant?.actorId === actor.id;
  const shaped    = !!actor.statuses?.has?.("shaped");
  const voidFlag  = !!actor.effects?.some?.(e => !e.disabled && e.flags?.exalted2e?.creatureOfVoid === true);
  const ledger    = actor.system?.trainingLedger ?? [];
  const breeding  = actor.system?.breedingBonus?.rating ?? 0;

  for (const c of charms) {
    const sys = c.system ?? {};
    const incompat = sys.incompatibleCharms ?? [];
    const state = computeCharmButtonState({
      duration:          sys.duration,
      keywords:          sys.keywords,
      active:            sys.active,
      isSubmodule:       sys.isSubmodule,
      effectivelyActive: sys.effectivelyActive,
      parentInstalled:   sys.parentInstalled,
      charmType:         sys.charmType,
      cost:              availableMotes === null ? null : parseCostFormula(sys.cost?.formula ?? ""),
      availableMotes,
      inCombat,
      isActorsTurn:      isTurn,
      shaped,
      voidCreature:      voidFlag,
      inTraining:        ledger.some(e => e.charmId === c.id),
      incompatibleOwned: incompat.length > 0 && actor.items.some(i =>
        i.type === "charm" && incompat.some(uid => i.system?.charmUid === uid)),
      minBreeding:       sys.minBreeding,
      breeding,
      // Infinite Mastery keeps its extra commitment on a charmSource effect, not on the charm flag.
      committed:         withMasteryCommitment(c.flags?.exalted2e?.committedMotes ?? null, masteryCommitmentOf(actor, c.id), masteryPoolOf(actor, c.id))
    });
    out[c.id] = presentCharmButtonState(state, i18n);
  }
  return out;
}

/** The Infinite Mastery commitment held by the effect that belongs to this charm, or 0. */
function masteryCommitmentOf(actor, charmId) {
  const ae = actor?.effects?.find?.(e => e.flags?.exalted2e?.charmSource === charmId
    && "masteryCommitment" in (e.flags?.exalted2e ?? {}));
  return Number(ae?.flags?.exalted2e?.masteryCommitment) || 0;
}

/** The pool an Infinite Mastery commitment was taken from ("peripheral" when unset). */
function masteryPoolOf(actor, charmId) {
  const ae = actor?.effects?.find?.(e => e.flags?.exalted2e?.charmSource === charmId
    && "masteryCommitment" in (e.flags?.exalted2e ?? {}));
  return ae?.flags?.exalted2e?.masteryPool === "personal" ? "personal" : "peripheral";
}
