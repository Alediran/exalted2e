// module/documents/charm-reversal.mjs
// Undo a charm activation from its ledger. Used by the chat card Reverse button and by the
// ephemeral Undo button. The caller checks permission and marks its own record as reversed.

import { planLedgerRefund } from "../rolls/activation-ledger.mjs";
import { planCommitmentOnReverse, commitmentFlagUpdate } from "../helpers/charm-commitment.mjs";

/**
 * True when undoing this activation must also remove what the charm left behind: a spawned weapon, or
 * anything tracked by an effect flagged charmSource (a Background granted to an ally, a bound NPC companion,
 * effects of a toggled charm). A charm that grants one of these can be instant, so it is not only the toggle.
 */
export function needsArtifactTeardown(ledger, charmSystem) {
  return !!(ledger?.spawnedWeapon || ledger?.toggledOn || charmSystem?.grantsBackground || charmSystem?.linksNpcCompanion);
}

/** Undo one entry: refund the ledger, undo the toggle, remove spawned weapon artifacts. */
async function reverseEntry(entry, actor) {
  const { updates } = planLedgerRefund(entry.ledger ?? {}, actor.system);
  if (Object.keys(updates).length > 0) await actor.update(updates);

  const charm = entry.charmId ? actor.items.get(entry.charmId) : null;
  if (!charm) return;
  const ledger = entry.ledger ?? {};
  if (ledger.stackedOn) {
    // Decrement one stack from a Stackable charm; turn off when the last stack is reversed.
    const newCount = Math.max(0, (charm.system.stackCount ?? 1) - 1);
    const upd = { "system.stackCount": newCount };
    if (newCount === 0) upd["system.active"] = false;
    Object.assign(upd, commitmentFlagUpdate(planCommitmentOnReverse({
      ledger, current: charm.flags?.exalted2e?.committedMotes ?? null, stacksLeft: newCount
    })));
    await charm.update(upd);
    return;
  }
  if (ledger.toggledOn && charm.system.active) {
    const upd = { "system.active": false };
    if (charm.system.keywords?.includes("Stackable")) upd["system.stackCount"] = 0;
    Object.assign(upd, commitmentFlagUpdate(planCommitmentOnReverse({ ledger })));
    await charm.update(upd);
  } else if (ledger.toggledOff && !charm.system.active) {
    await charm.update({ "system.active": true, ...commitmentFlagUpdate(planCommitmentOnReverse({ ledger })) });
  }
  if (needsArtifactTeardown(ledger, charm.system)) await charm._removeCharmWeaponArtifacts();
}

/**
 * @param {{ combined?: boolean, actorId?: string, charmId?: string, ledger?: object,
 *           entries?: Array<{ actorId?: string, charmId?: string, ledger?: object, reversed?: boolean }> }} record
 * @param {Actor} fallbackActor  the actor to use when an entry has no actorId
 */
export async function reverseCharmRecord(record, fallbackActor) {
  if (record.combined) {
    for (const entry of record.entries ?? []) {
      if (entry.reversed) continue;
      const entryActor = entry.actorId ? game.actors.get(entry.actorId) : fallbackActor;
      if (!entryActor) continue;
      await reverseEntry(entry, entryActor);
    }
    return;
  }
  await reverseEntry({ charmId: record.charmId, ledger: record.ledger }, fallbackActor);
}
