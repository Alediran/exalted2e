// module/documents/spell-reversal.mjs
// Undo a spell cast from its ledger. Used by the chat card Reverse button and by the ephemeral Undo
// button. The caller checks permission and marks its own record as reversed.

/**
 * Refund the motes and willpower a cast spent, and delete any effects tagged to the cast.
 * @param {{ motesFromPrimary?: number, motesFromSecondary?: number, primaryPool?: string,
 *           secondaryPool?: string, wpCommitted?: number }} record
 * @param {Actor} actor
 * @param {{ sourceId?: string|null }} [opts]  id the cast tagged its effects with (the chat message id);
 *   null when the cast has no chat message
 */
export async function reverseSpellCast(record, actor, { sourceId = null } = {}) {
  if (typeof actor.recoverMotes === "function") {
    if ((record.motesFromPrimary ?? 0) > 0) {
      await actor.recoverMotes(record.motesFromPrimary, record.primaryPool ?? "peripheral");
    }
    if ((record.motesFromSecondary ?? 0) > 0) {
      await actor.recoverMotes(record.motesFromSecondary, record.secondaryPool ?? "personal");
    }
  }

  if ((record.wpCommitted ?? 0) > 0) {
    const currentWp = actor.system?.willpower?.value ?? 0;
    const maxWp     = actor.system?.willpower?.max  ?? 0;
    await actor.update({
      "system.willpower.value": Math.min(maxWp, currentWp + record.wpCommitted)
    });
  }

  // Delete any AEs this spell cast created (tagged by payload system).
  if (sourceId) {
    for (const ae of [...actor.effects]) {
      if (ae.flags?.exalted2e?.spellCastSource === sourceId) await ae.delete();
    }
  }
}
