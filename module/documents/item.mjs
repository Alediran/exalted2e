import { ex2eConfirm, ex2ePrompt, ex2eWait } from "../apps/ex2e-dialog.mjs";
import { normalizeCost, parseCostFormula, moteCostString } from "../rolls/activation-ledger.mjs";
import { buildCharmWeaponData } from "./charm-weapon-data.mjs";
import { getOutOfAspectSurcharge, getForeignCharmSurcharge, getCelestialMASurcharge } from "../helpers/aspect-surcharge.mjs";
import { computeFoiSurcharge } from "../helpers/foi-helpers.mjs";
import { SCOPE_TO_TYPE } from "../rolls/charm-event-math.mjs";
import { initialRemainingActions } from "../helpers/charm-deactivation.mjs";
import { EX2E } from "../config.mjs";
import { planCommitmentOnActivate, commitmentFlagUpdate } from "../helpers/charm-commitment.mjs";
import { relayActorOp, relayCreateItems, relayDeleteItems } from "../combat/foreign-writes-game.mjs";
import { itemCardFamily } from "../helpers/chat-card.mjs";
import { itemDescription } from "../helpers/localize-description.mjs";
import { presentOrLegacy, liveAudience, liveFormat } from "../live/gate.mjs";
import { charmActivationFields, combinedActivationFields, ledgerCostParts } from "../live/builders.mjs";

/**
 * Item hook runs (_onCreate auto-activation, _onUpdate effect sync) that are still working.
 * Foundry does not wait for these hooks, so a caller that must know the work is done
 * (the Quench cleanup, before it deletes the actor the effects belong to) awaits
 * settlePendingItemHooks().
 */
export const pendingItemHooks = new Set();

/** Resolve when every running item hook has finished (or failed). */
export async function settlePendingItemHooks() {
  await Promise.allSettled([...pendingItemHooks]);
}

function trackItemHook(run) {
  pendingItemHooks.add(run);
  const done = () => pendingItemHooks.delete(run);
  run.then(done, done);
  return run;
}

/**
 * ExaltedItem – extends the base Foundry Item document.
 */
export class ExaltedItem extends Item {

  /** @override */
  prepareData() {
    super.prepareData();
  }

  /** @override */
  prepareDerivedData() {
    super.prepareDerivedData();
  }

  /** @override — auto-activate permanent charms when added to an actor. */
  _onCreate(data, options, userId) {
    return trackItemHook(this._onCreateWork(data, options, userId));
  }

  async _onCreateWork(data, options, userId) {
    await super._onCreate(data, options, userId);
    if (game.userId !== userId) return;
    if (this.type !== "charm" || this.system.duration !== "permanent" || !this.actor) return;
    await this.activateCharm({ skipXpConfirm: true, skipChatCard: true });
  }

  /** @override — re-sync synth AEs for permanent charms when their system data changes. */
  _onUpdate(changed, options, userId) {
    return trackItemHook(this._onUpdateWork(changed, options, userId));
  }

  async _onUpdateWork(changed, options, userId) {
    await super._onUpdate(changed, options, userId);
    if (game.userId !== userId) return;
    if (this.type !== "charm" || this.system.duration !== "permanent" || !this.actor) return;
    if (!foundry.utils.hasProperty(changed, "system")) return;
    const { applyCharmAEs } = await import("../combat/form-charms.mjs");
    const stale = this.actor.effects.filter(
      e => e.flags?.exalted2e?.synthAE && e.flags.exalted2e.charmSource === this.id
    );
    for (const ae of stale) await ae.delete();
    // Enhancing charms only have AEs while the base charm is active.
    const sys = this.system;
    if (!sys.enhancesCharmUid || this.actor.items.some(
      i => i.type === "charm" && i.system?.charmUid === sys.enhancesCharmUid && i.system?.active
    )) {
      await applyCharmAEs(this.actor, this, this.getRollData?.() ?? {});
    }
  }

  /**
   * Apply attunement-commitment deltas to the parent character's peripheral
   * pool when the `attuned` flag or `attunementCost` changes on an artifact.
   * Attuning moves motes out of `value` (they become committed); un-attuning
   * returns them (capped at max).
   */
  async _preUpdate(changed, options, user) {
    await super._preUpdate(changed, options, user);
    const actor = this.actor;
    if (!actor || actor.type !== "character") return;
    if (this.type !== "weapon" && this.type !== "armor") return;
    if (!this.system.artifact) return;

    const oldAttuned = this.system.attuned ?? false;
    const newAttuned = changed.system?.attuned ?? oldAttuned;
    const oldCost    = this.system.attunementCost ?? 0;
    const newCost    = changed.system?.attunementCost ?? oldCost;

    const oldCommit  = oldAttuned ? oldCost : 0;
    const newCommit  = newAttuned ? newCost : 0;
    const delta      = newCommit - oldCommit;
    if (delta === 0) return;

    if (delta > 0) {
      // Resolve which pool to commit from. Priority:
      //   1. options.attunePool — explicit choice from automation, tests, or the
      //      Surging-Essence-Reactor path; skips the interactive dialog entirely.
      //   2. existing attunePool flag — a cost increase on an already-attuned
      //      artifact reuses the pool chosen when it was first attuned.
      //   3. fresh interactive attune (`!oldAttuned && newAttuned`) — prompt when
      //      both pools can pay; otherwise auto-pick the only funded pool.
      //   4. fallback — peripheral.
      // The dialog is gated on a fresh attune so programmatic attune flips
      // (cost changes, SER, drag-in, automated tests) never block on it.
      const isFreshAttune = !oldAttuned && newAttuned;
      // The stored flag only applies to a cost change on an already-attuned artifact.
      // A fresh attune must ask again: the flag is cleared on un-attune, and this
      // guard also covers items that still carry a stale one.
      let chosenPool = options?.attunePool
        ?? (oldAttuned ? this.getFlag?.("exalted2e", "attunePool") : null)
        ?? null;

      if (!chosenPool) {
        const peripheral = actor.system.motes.peripheral ?? { value: 0, max: 0 };
        const personal   = actor.system.motes.personal   ?? { value: 0, max: 0 };
        const periAvail  = peripheral.value ?? 0;
        const persAvail  = personal.value  ?? 0;

        if (isFreshAttune && periAvail > 0 && persAvail > 0) {
          const periLabel = `${game.i18n.localize("EX2E.MotesPeripheral")} (${periAvail} ${game.i18n.localize("EX2E.Available")})`;
          const persLabel = `${game.i18n.localize("EX2E.MotesPersonal")} (${persAvail} ${game.i18n.localize("EX2E.Available")})`;
          const result = await ex2ePrompt({
            window: { title: game.i18n.format("EX2E.AttunementPoolTitle", { name: this.name, cost: delta }) },
            content: `
<p>${game.i18n.format("EX2E.AttunementPoolBody", { cost: delta })}</p>
<div class="ex2e-field">
  <label>${game.i18n.localize("EX2E.AttunementPoolChoose")}</label>
  <select name="pool">
    <option value="peripheral">${periLabel}</option>
    <option value="personal">${persLabel}</option>
  </select>
</div>`,
            ok: {
              label: game.i18n.localize("EX2E.Attune"),
              callback: (_ev, button) => button.form.elements.pool?.value ?? "peripheral"
            }
          });
          if (!result) {
            // User cancelled: the update is blocked, but a submitOnChange sheet
            // still shows the checkbox ticked. Re-render so it matches the data.
            this.sheet?.render?.();
            this.actor?.sheet?.render?.();
            return false;
          }
          chosenPool = result;
        } else if (persAvail > 0 && periAvail <= 0) {
          chosenPool = "personal";
        } else {
          chosenPool = "peripheral";
        }
      }

      const pool     = actor.system.motes[chosenPool] ?? actor.system.motes.peripheral;
      const newValue = Math.min(pool.max ?? 0, Math.max(0, (pool.value ?? 0) - delta));
      await actor.update({ [`system.motes.${chosenPool}.value`]: newValue });
      // Record which pool was used so un-attune can refund to the same pool
      if (foundry.utils?.mergeObject) {
        foundry.utils.mergeObject(changed, { flags: { exalted2e: { attunePool: chosenPool } } });
      }
    } else {
      // Un-attuning — refund to whichever pool the motes came from
      const attunePool = this.getFlag?.("exalted2e", "attunePool") ?? "peripheral";
      const pool     = actor.system.motes[attunePool];
      const newValue = Math.min(pool.max ?? 0, Math.max(0, (pool.value ?? 0) - delta)); // delta < 0, so subtracting a negative = adding
      await actor.update({ [`system.motes.${attunePool}.value`]: newValue });
      // Forget the pool so the next attune asks again.
      if (foundry.utils?.mergeObject) {
        foundry.utils.mergeObject(changed, { flags: { exalted2e: { "-=attunePool": null } } });
      }
    }
  }

  /**
   * Mark this weapon, armor, or equipment as broken or repaired.
   * @param {boolean} [broken=true]
   */
  async setBroken(broken = true) {
    if (!["weapon", "armor", "equipment"].includes(this.type)) return;
    return this.update({ "system.isBroken": broken });
  }

  /**
   * Block deletion of the system-managed Unarmed Attacks weapon, and return
   * committed motes to the pool if an attuned artifact is deleted.
   */
  async _preDelete(options, user) {
    // The Unarmed Attacks weapon is part of every character by design —
    // refuse to delete it regardless of who triggered the delete.
    if (this.type === "weapon" && this.getFlag("exalted2e", "unarmed")) {
      ui.notifications.warn(game.i18n.localize("EX2E.CannotRemoveUnarmed"));
      return false;
    }
    this._isBeingDeleted = true;
    await super._preDelete(options, user);
    // Deleting an active charm: remove all charmSource AEs and spawned weapons.
    if (this.type === "charm" && this.actor
        && (this.system?.active || this.system?.attack?.enabled)) {
      await this._removeCharmWeaponArtifacts();
    }
    // Form item deletion: if this form is the actor's active form or
    // designated spirit shape, null the dangling reference so the sheet
    // doesn't show a broken link.
    if (this.type === "form" && this.actor?.type === "character") {
      const sys = this.actor.system.splat?.lunar;
      const updates = {};
      if (sys?.activeFormId === this.id)      updates["system.splat.lunar.activeFormId"]      = "";
      if (sys?.spiritShapeFormId === this.id) updates["system.splat.lunar.spiritShapeFormId"] = "";
      if (Object.keys(updates).length) await this.actor.update(updates);
    }
    const actor = this.actor;
    if (!actor || actor.type !== "character") return;
    if (this.type !== "weapon" && this.type !== "armor") return;
    if (!(this.system.artifact && this.system.attuned)) return;

    const cost = this.system.attunementCost ?? 0;
    if (cost <= 0) return;

    const attunePool = this.getFlag?.("exalted2e", "attunePool") ?? "peripheral";
    const pool       = actor.system.motes[attunePool] ?? actor.system.motes.peripheral;
    const newValue   = Math.min(pool.max ?? 0, (pool.value ?? 0) + cost);
    await actor.update({ [`system.motes.${attunePool}.value`]: newValue });
  }

  // ── Charm Helpers ──────────────────────────────────────────────────────

  /**
   * Activate this charm on the owning actor, spending motes as required.
   *
   * @param {object}  [opts]
   * @param {boolean} [opts.skipXpConfirm=false] Suppress the XP confirmation
   *     dialog — Combo activation funnels the total XP into a single
   *     up-front confirm, so per-charm confirms would be double-prompting.
   * @param {string}  [opts.via=null] Diagnostic tag stamped into the
   *     activation ledger (`ledger.via`). Currently only "combo" is used;
   *     reserved for a possible future consolidated-Reverse path.
   * @param {{flowId:string, step:number, ownerId:string}|null} [opts.flow=null]
   *     Ephemeral attack flow this activation belongs to (Third Excellency). Only the
   *     ephemeral event carries it, so the flow can rewind when the activation is undone.
   * @returns {Promise<boolean>} true if activation succeeded.
   */
  async activateCharm({ skipXpConfirm = false, skipChatCard = false, ledgerBucket = null, via = null, explicitTargetActor = null, explicitMotesOverride = null, flow = null } = {}) {
    if (this.type !== "charm") return false;
    const actor = this.actor;
    if (!actor) return false;

    const isToggleable = this.system.duration !== "instant" && this.system.duration !== "permanent";
    const isStackable  = isToggleable && (this.system.keywords ?? []).includes("Stackable");
    // Stackable charms never turn off via the sheet button — each click adds a stack.
    const turningOff   = isToggleable && this.system.active && !isStackable;

    const _costParsed = parseCostFormula(this.system.cost?.formula ?? "");
    const permEss     = _costParsed?.permanentEssence  ?? 0;
    const permWp      = _costParsed?.permanentWillpower ?? 0;

    if (this.system.isSubmodule && !this.system.effectivelyActive && !turningOff) {
      ui.notifications.warn(game.i18n.localize("EX2E.SubmoduleNotActive"));
      return false;
    }

    // ── Action-Only gate ───────────────────────────────────────────────────
    // Action-Only charms cannot be used as reflexive counters or out-of-turn
    // activations. The restriction only applies inside an active combat; in
    // narrative scenes any character may activate freely.
    if (!turningOff && this.system.keywords?.includes("Action-Only") && game.combat?.started) {
      if (game.combat.combatant?.actorId !== actor.id) {
        ui.notifications.warn(
          game.i18n.format("EX2E.ActionOnlyCharmForbidden", { name: this.name })
        );
        return false;
      }
    }

    // ── ShapedOnly gate ────────────────────────────────────────────────────
    // ShapedOnly charms require the raksha to be currently Shaped — wearing
    // their natural raksha form rather than a mortal Assumption.
    if (!turningOff && this.system.keywords?.includes("ShapedOnly")) {
      if (!actor.statuses?.has("shaped")) {
        ui.notifications.warn(
          game.i18n.format("EX2E.ShapedOnlyCharmForbidden", { name: this.name })
        );
        return false;
      }
    }

    // ── Axiomatic gate ─────────────────────────────────────────────────────
    // Axiomatic charms cannot be used by creatures of the Void.
    if (!turningOff && (this.system.keywords ?? []).includes("Axiomatic")) {
      const isVoid = !!actor.effects?.some(
        e => !e.disabled && e.flags?.exalted2e?.creatureOfVoid === true
      );
      if (isVoid) {
        ui.notifications.warn(
          game.i18n.format("EX2E.AxiomaticForbiddenForVoid", { name: this.name })
        );
        return false;
      }
    }

    // ── Training gate ──────────────────────────────────────────────────────
    // A charm in the training ledger cannot be activated until training is
    // marked complete by the GM.
    if (!turningOff && this.type === "charm") {
      const inTraining = (actor.system.trainingLedger ?? []).some(
        e => e.charmId === this.id
      );
      if (inTraining) {
        ui.notifications.warn(
          game.i18n.format("EX2E.TrainingNotComplete", { name: this.name })
        );
        return false;
      }
    }

    // ── Incompatible charms gate ───────────────────────────────────────────
    if (!turningOff && (this.system.incompatibleCharms ?? []).length > 0) {
      const conflict = actor.items.find(i =>
        i.type === "charm" &&
        this.system.incompatibleCharms.some(uid => i.system?.charmUid === uid)
      );
      if (conflict) {
        ui.notifications.error(
          game.i18n.format("EX2E.IncompatibleCharmOwned", { name: conflict.name })
        );
        return false;
      }
    }

    // ── Native-only MA style gate ──────────────────────────────────────────
    if (!turningOff && this.system.nativeOnly) {
      const allNativeStyles = game.settings.get("exalted2e", "nativeMartialArtsStyles") ?? {};
      const nativeStyles    = allNativeStyles[actor.system?.exaltType ?? ""] ?? [];
      const charmStyle   = this.system.martialArtsStyleName ?? "";
      if (!charmStyle || !nativeStyles.includes(charmStyle)) {
        ui.notifications.error(
          game.i18n.format("EX2E.NativeCharmForbidden", { name: this.name })
        );
        return false;
      }
    }

    // ── Breeding gate ──────────────────────────────────────────────────────
    if (!turningOff && (this.system.minBreeding ?? 0) > 0) {
      const actorBreeding = actor.system.breedingBonus?.rating ?? 0;
      if (actorBreeding < this.system.minBreeding) {
        ui.notifications.warn(game.i18n.format("EX2E.CharmRequiresBreeding", {
          name: this.name, min: this.system.minBreeding, have: actorBreeding
        }));
        return false;
      }
    }

    // ── Form-type charm: one-at-a-time enforcement ────────────────────────
    // For toggle-on: enforce one-Form-at-a-time; deactivate any existing Form
    //   first, then fall through to the normal path (costs, weapon artifacts,
    //   active toggle, DV penalty, chat card, etc.).
    // For toggle-off: fall through directly — the universal sustained-teardown
    //   block below calls _removeCharmWeaponArtifacts() for all isToggleable charms.
    if (this.system.keywords?.includes("Form-type")) {
      if (!turningOff) {
        // TODO: Prismatic Arrangement of Creation Style — skip one-Form limit
        // when actor has that Form's capstone active.
        const oldCharm = actor.items.find(i =>
          i.type === "charm"
            && i.system?.keywords?.includes("Form-type")
            && i.system?.active
            && i.id !== this.id
        );
        if (oldCharm) {
          const { deactivateForm } = await import("../combat/form-charms.mjs");
          const confirmed = await ex2eConfirm({
            title: game.i18n.localize("EX2E.FormSwapTitle"),
            body:  game.i18n.format("EX2E.FormSwapContent", {
              old: oldCharm.name,
              new: this.name
            })
          });
          if (!confirmed) return false;
          await deactivateForm(oldCharm);
        }
      }
      // toggle-off: fall through — expanded teardown below handles charmSource AEs
    }

    const sys      = this.system;
    const cost     = sys.cost ?? {};
    const motePool = "peripheral";  // default pool; chosen at activation time
    // isToggleable and turningOff are already declared above

    // Soft prerequisite check: warn (non-blocking) if any prereq group has
    // no satisfying owned charm. Homebrew / house-rule builds can always
    // activate regardless, so this is informational, not gating.
    if (!turningOff) {
      const { evaluateCharmPrereqs } = await import("../helpers/charm-prereqs.mjs");
      const report = evaluateCharmPrereqs(this, actor);
      const missing = report.filter(r => !r.satisfied);
      if (missing.length > 0) {
        const missingLabels = missing.map(m => m.label || "?").join("; ");
        ui.notifications.warn(game.i18n.format("EX2E.PrereqMissingToast", {
          charm:   this.name,
          missing: missingLabels
        }));
      }
    }

    const isInfiniteMastery = sys.excellency === "infiniteMastery";
    let masteryCommittedNow = 0;
    let masteryPoolNow = "peripheral";
    // Mastery commitment (Infinite [Ability] Mastery charms).
    // Stored as a flags-only AE tagged charmSource so _removeCharmWeaponArtifacts
    // cleans it up automatically on toggle-off or charm deletion.
    if (!turningOff && sys.excellency === "infiniteMastery") {
      const existingAE = actor.effects.find(
        e => e.flags?.exalted2e?.charmSource === this.id
          && "masteryCommitment" in (e.flags?.exalted2e ?? {})
      );
      const oldCommitment = existingAE ? (existingAE.flags.exalted2e.masteryCommitment ?? 0) : 0;
      const oldPool       = existingAE?.flags?.exalted2e?.masteryPool ?? "peripheral";
      if (existingAE) await existingAE.delete();

      const essence   = actor?.system?.essence?.value ?? 1;
      const maxCommit = essence >= 4 ? 9999 : 6;
      const capWarning = maxCommit !== 9999
        ? `<p class="ex2e-note ex2e-note--warning">${game.i18n.format("EX2E.MasteryCommitCapWarning", { max: maxCommit })}</p>`
        : "";
      const periAvail = actor.system.motes?.peripheral?.value ?? 0;
      const persAvail = actor.system.motes?.personal?.value ?? 0;
      const defaultPool = existingAE ? oldPool : (periAvail <= 0 && persAvail > 0 ? "personal" : "peripheral");
      const poolLabel = (key, avail) => `${game.i18n.localize(key === "personal" ? "EX2E.MotesPersonal" : "EX2E.MotesPeripheral")} (${avail} ${game.i18n.localize("EX2E.Available")})`;
      const poolField = (actor.system.motes?.personal && actor.system.motes?.peripheral) ? `
<div class="ex2e-field">
  <label>${game.i18n.localize("EX2E.AttunementPoolChoose")}</label>
  <select name="pool">
    <option value="peripheral" ${defaultPool === "peripheral" ? "selected" : ""}>${poolLabel("peripheral", periAvail)}</option>
    <option value="personal" ${defaultPool === "personal" ? "selected" : ""}>${poolLabel("personal", persAvail)}</option>
  </select>
</div>` : "";
      const content = `
<div class="ex2e-row">
  <label>${game.i18n.localize("EX2E.MasteryCommitment")}</label>
  <input class="ex2e-input-xs" type="number" name="commitment" value="${Math.min(oldCommitment, maxCommit)}"
         min="0" max="${maxCommit === 9999 ? "" : maxCommit}">
</div>
${poolField}
${capWarning}`;
      const result = await ex2ePrompt({
        window: { title: game.i18n.format("EX2E.MasteryCommitDialog", { name: this.name }) },
        content,
        ok: { callback: (_ev, button) => ({
          commitment: Math.min(maxCommit, Math.max(0, parseInt(button.form.elements.commitment.value) || 0)),
          pool: button.form.elements.pool?.value === "personal" ? "personal" : "peripheral"
        }) }
      });
      if (result === null || result === undefined) return false;
      const clampedResult = Math.min(maxCommit === 9999 ? Infinity : maxCommit, Math.max(0, result.commitment));
      const chosenPool = actor.system.motes?.[result.pool] ? result.pool : "peripheral";

      const _raMastery = initialRemainingActions(sys.duration);
      await actor.createEmbeddedDocuments("ActiveEffect", [{
        name:     this.name,
        img:      this.img ?? "icons/svg/aura.svg",
        transfer: false,
        flags:    {
          exalted2e: {
            charmSource:       this.id,
            masteryCommitment: clampedResult,
            masteryPool:       chosenPool,
            masteryAbility:    sys.ability,
            baseCostMotes:     _costParsed?.motes ?? 0,
            charmDuration:     sys.duration,
            ...(_raMastery !== null ? { remainingActions: _raMastery } : {})
          }
        }
      }]);

      // A changed pool refunds the old commitment to its pool and charges the whole new amount.
      const samePool = chosenPool === oldPool;
      const delta    = samePool ? clampedResult - oldCommitment : clampedResult;
      const motesUpdate = {};
      if (!samePool && oldCommitment > 0) {
        const oldP = actor.system.motes[oldPool];
        if (oldP) motesUpdate[`system.motes.${oldPool}.value`] = Math.min(oldP.max ?? 0, (oldP.value ?? 0) + oldCommitment);
      }
      if (delta > 0) { masteryCommittedNow = delta; masteryPoolNow = chosenPool; }
      if (delta !== 0) {
        const pool = actor.system.motes[chosenPool];
        motesUpdate[`system.motes.${chosenPool}.value`] =
          Math.max(0, Math.min(pool.max ?? 0, (pool.value ?? 0) - delta));
      }
      if (Object.keys(motesUpdate).length) await actor.update(motesUpdate);
    }

    // Spend all resource costs up front. Shared with castSpell() so both
    // paths use the same resolution order + XP confirmation + ledger shape.
    // When turning a sustained charm OFF, we skip spending entirely — the
    // original commit already paid its costs, and toggling back off is
    // a free action.
    let cooperation = null;
    let ledger;
    let _selectedActiveTier = null; // set in Step A (else branch); read in Step B and tiersApplied
    let _passiveTiers = [];         // set in else branch; read in Step B
    let _me = null;                 // mergeEffects fn; set in else branch; read in Step B
    if (turningOff) {
      ledger = {
        moteBreakdown: null, willpower: 0, bashing: 0, lethal: 0,
        aggravated: 0, xp: 0,
        permanentEssence:   0,
        permanentWillpower: 0,
        toggledOn: false, toggledOff: false, stackedOn: false,
        spawnedWeapon: false, rolledInstant: false,
        cooperation: null,
        via
      };
    } else {
      const { _qualifyingTiers: _qt, mergeEffects: _meImport } = await import("../rolls/charm-tier-math.mjs");
      _me = _meImport;
      const { passive: _pt, active: _activeTiers } = _qt(actor, this);
      // Snapshot as plain objects immediately — DataModel re-init after this.update() can
      // reinitialize array-item references back to schema defaults.
      _passiveTiers = _pt.map(t => foundry.utils.deepClone(t));

      // Step A — active tier selection (before costs so tier cost can be appended)
      if (_activeTiers.length > 0) {
        const { TierSelectionDialog } = await import("../apps/tier-selection-dialog.mjs");
        const _dialogResult = await TierSelectionDialog.prompt({ active: _activeTiers });
        if (_dialogResult === null) return false;
        if (!_dialogResult.standard) _selectedActiveTier = foundry.utils.deepClone(_dialogResult.tier);
      }
      // If an active tier was selected, append its cost formula to the base cost
      const _tierCostFormula = _selectedActiveTier?.cost?.formula ?? "";
      const _effectiveCostFormula = _tierCostFormula
        ? [sys.cost?.formula ?? "", _tierCostFormula].filter(Boolean).join(", ")
        : (sys.cost?.formula ?? "");

      const surcharge    = getOutOfAspectSurcharge(actor, this) + getForeignCharmSurcharge(actor, this) + getCelestialMASurcharge(actor, this);
      const costParsed   = _costParsed;   // already computed above

      // Resolve variable mote cost. explicitMotesOverride skips dialogs (for tests/automation).
      let motesOverride;
      let surchargeExtra = null;
      if (explicitMotesOverride !== null) {
        motesOverride = explicitMotesOverride + surcharge;
        // Attack dialog pre-computes total motes and passes them as motesOverride,
        // skipping the variable-cost dialog.  Compute resolvedUnits here so that
        // rollAttack pre-eval can scale per-unit effects (e.g. postSoakDicePerMote).
        if (costParsed?.moteVar?.type === 'perUnit') {
          const { rate, rateN } = costParsed.moteVar;
          const base  = costParsed.motes;
          const units = Math.max(0, Math.round((explicitMotesOverride - base) * rateN / rate));
          await this.update({ 'system.resolvedUnits': units });
        }
      } else if ((costParsed?.moteVar && !isInfiniteMastery) || costParsed?.surcharge?.length) {
        // Infinite Mastery: the open-ended "+" IS the commitment already asked for above,
        // so do not ask for the variable mote amount a second time.
        const resolved = await this._resolveVariableMoteCost(cost, costParsed, { skipMoteVar: isInfiniteMastery });
        if (resolved === null) return false;
        ({ surchargeExtra } = resolved);
        motesOverride = resolved.motes + surcharge;
        if (costParsed.moteVar?.type === 'perUnit') {
          const { rate, rateN } = costParsed.moteVar;
          const base  = costParsed.motes;
          const units = Math.max(0, Math.round((resolved.motes - base) * rateN / rate));
          await this.update({ 'system.resolvedUnits': units });
        }
      } else if (surcharge > 0) {
        motesOverride = (costParsed?.motes ?? 0) + surcharge;
      }

      // Resolve variable gossamer cost (Xg).
      let gossamerOverride;
      if (costParsed?.gossamerVar) {
        const resolved = await this._resolveVariableGossamerCost(costParsed);
        if (resolved === null) return false;
        gossamerOverride = resolved;
      }

      // ── Touch gate ─────────────────────────────────────────────────────
      // Touch charms on a non-consenting target require a Dex+MA attack to
      // establish physical contact before the costs are spent. No target =
      // assumed willing (or already in touch range narratively).
      if ((sys.keywords ?? []).includes("Touch")) {
        const touchTarget = explicitTargetActor
          ?? game.user.targets.first()?.actor
          ?? null;
        if (touchTarget) {
          const dex = actor.system.attributes?.dexterity?.value ?? 0;
          const ma  = actor.system.abilities?.martialArts?.value ?? 0;
          const { ExaltedRoll } = await import("../rolls/exalted-roll.mjs");
          const touchRoll = await new ExaltedRoll({ pool: Math.max(1, dex + ma), actorName: actor.name }).evaluate();
          const touchDV   = touchTarget.currentDodgeDV ?? 0;
          if (touchRoll.successes <= touchDV) {
            ui.notifications.warn(
              game.i18n.format("EX2E.TouchKeywordFailed", { charm: this.name, target: touchTarget.name })
            );
            return false;
          }
          ui.notifications.info(
            game.i18n.format("EX2E.TouchKeywordSuccess", { charm: this.name, target: touchTarget.name })
          );
        }
      }

      const isOffensive = this._isCharmOffensive();
      ledger = await this._spendActivationCosts(
        { ...cost, formula: _effectiveCostFormula },
        { motePool, skipXpConfirm, motesOverride, gossamerOverride, allowOverdrive: isOffensive }
      );
      if (!ledger) return false;

      // Grant Overdrive motes on activation if the charm specifies them
      if (sys.overdriveMotes) {
        const rollData = actor.getRollData?.() ?? {};
        const _odMotes = evaluateCharmFormula(sys.overdriveMotes, rollData, 0);
        if (_odMotes > 0) await actor.addOverdriveMotes(_odMotes);
      }

      // Spend non-mote costs from the selected surcharge option (motes already in motesOverride).
      if (surchargeExtra) {
        if (surchargeExtra.willpower > 0) {
          const wp = Number(actor.system.willpower?.value) || 0;
          await actor.update({ "system.willpower.value": Math.max(0, wp - surchargeExtra.willpower) });
          ledger.willpower += surchargeExtra.willpower;
        }
        if (surchargeExtra.bashingHealth > 0) {
          await actor.applyDamage(surchargeExtra.bashingHealth, "bashing");
          ledger.bashing += surchargeExtra.bashingHealth;
        }
        if (surchargeExtra.lethalHealth > 0) {
          await actor.applyDamage(surchargeExtra.lethalHealth, "lethal");
          ledger.lethal += surchargeExtra.lethalHealth;
        }
        if (surchargeExtra.aggravatedHealth > 0) {
          await actor.applyDamage(surchargeExtra.aggravatedHealth, "aggravated");
          ledger.aggravated += surchargeExtra.aggravatedHealth;
        }
        if (surchargeExtra.xp > 0) {
          const xp = Number(actor.system.experience?.value) || 0;
          await actor.update({ "system.experience.value": Math.max(0, xp - surchargeExtra.xp) });
          ledger.xp += surchargeExtra.xp;
        }
      }
      // Charm-specific ledger flags that _spendActivationCosts doesn't know
      // about live alongside the shared ones.
      // Infinite Mastery: the extra committed motes are part of what this activation spent.
      if (masteryCommittedNow > 0) { ledger.masteryCommitted = masteryCommittedNow; ledger.masteryPool = masteryPoolNow; }
      ledger.permanentEssence   = permEss;
      ledger.permanentWillpower = permWp;
      ledger.toggledOn     = false;
      ledger.toggledOff    = false;
      ledger.spawnedWeapon = false;
      ledger.rolledInstant = false;
      ledger.via           = via;

      ledger.tiersApplied = [];
      for (const t of _passiveTiers) ledger.tiersApplied.push({ label: t.label, type: "passive" });
      if (_selectedActiveTier !== null) ledger.tiersApplied.push({ label: _selectedActiveTier.label, type: "active" });

      if (permEss > 0 || permWp > 0) {
        await actor.createEmbeddedDocuments("ActiveEffect", [{
          name:  this.name,
          flags: { exalted2e: { permanentCost: { essence: permEss, willpower: permWp }, sourceItem: this.id } }
        }]);
      }

      if (sys.keywords?.includes("Cooperative")) {
        const { CooperativeCharmDialog } = await import("../dialogs/cooperative-charm-dialog.mjs");
        const result = await CooperativeCharmDialog.prompt(this, actor);
        if (result?.supporters?.length) {
          cooperation = { supporters: [], bonusDice: 0 };
          for (const supporter of result.supporters) {
            const breakdown = await supporter.spendMotes(_costParsed?.motes ?? 0, "peripheral", { allowOverdrive: isOffensive });
            if (breakdown) {
              cooperation.supporters.push({ actorId: supporter.id, name: supporter.name, motesPaid: _costParsed?.motes ?? 0 });
            } else {
              ui.notifications?.warn(game.i18n.format("EX2E.CooperationSpendFailed", { name: supporter.name }));
            }
          }
          cooperation.bonusDice = cooperation.supporters.length * (sys.cooperationBonusDice ?? 0);
          if (cooperation.supporters.length === 0) cooperation = null;
        }
      }
      ledger.cooperation = cooperation;

      // M67/M68 — Mote loan / willpower gift to a Circle ally
      if (sys.moteLoan?.enabled || sys.willpowerGift?.enabled) {
        const circleFolder = game.folders.find(f => f.flags?.exalted2e?.theCircle === true);
        const allies = circleFolder
          ? game.actors.filter(a => a.folder?.id === circleFolder.id && a.id !== actor.id)
          : [];
        if (allies.length === 0) {
          ui.notifications.warn(game.i18n.localize("EX2E.NoCircleAlliesFound"));
        } else {
          const radioHtml = allies.map(a =>
            `<label><input class="ex2e-radio" type="radio" name="allyId" value="${a.id}"> ${a.name}</label>`
          ).join("");
          const pickedId = await ex2ePrompt({
            window:  { title: game.i18n.localize("EX2E.SelectAllyTitle") },
            content: `<p>${game.i18n.localize("EX2E.SelectAllyPrompt")}</p><form class="ex2e-choice-list">${radioHtml}</form>`,
            ok: {
              callback: (_event, _button, dialog) => {
                const checked = dialog.element.querySelector("input[name='allyId']:checked");
                return checked?.value ?? null;
              }
            }
          });
          if (pickedId) {
            const targetAlly = game.actors.get(pickedId);
            if (targetAlly) {
              const rollData = actor.getRollData?.() ?? {};
              if (sys.moteLoan?.enabled && sys.moteLoan?.formula) {
                const raw = Number(evaluateCharmFormula(sys.moteLoan.formula, rollData, 0));
                const cap = sys.moteLoan.maxReceive ?? 0;
                const amt = cap > 0 ? Math.min(raw, cap) : raw;
                if (amt > 0) {
                  await relayActorOp(targetAlly, "recoverMotes", { amount: amt, pool: "peripheral" }, () => targetAlly.recoverMotes(amt, "peripheral"));
                  ui.notifications.info(game.i18n.format("EX2E.MoteLoanSuccess", { amount: amt, name: targetAlly.name }));
                }
              }
              if (sys.willpowerGift?.enabled && sys.willpowerGift?.formula) {
                const raw = Number(evaluateCharmFormula(sys.willpowerGift.formula, rollData, 0));
                const cap = sys.willpowerGift.maxTarget ?? 0;
                const amt = cap > 0 ? Math.min(raw, cap) : raw;
                if (amt > 0) {
                  await relayActorOp(targetAlly, "receiveWillpower", { amount: amt }, () => targetAlly.receiveWillpower(amt));
                  ui.notifications.info(game.i18n.format("EX2E.WillpowerGiftSuccess", { amount: amt, name: targetAlly.name }));
                }
              }
            }
          }
        }
      }
    }

    // M73 — Capture a spirit's Essence pattern into a malados item on this actor.
    if (!turningOff && sys.capturesMalados) {
      const html = `
        <p>${game.i18n.localize("EX2E.CapturesMaladosPrompt")}</p>
        <div class="ex2e-field">
          <label>${game.i18n.localize("EX2E.SpiritName")}</label>
          <input type="text" name="spiritName">
        </div>
        <div class="ex2e-row">
          <label>${game.i18n.localize("EX2E.EssenceRating")}</label>
          <input class="ex2e-input-xs" type="number" name="essenceRating" value="1" min="1" max="10">
        </div>`;
      const result = await ex2ePrompt({
        window:  { title: game.i18n.localize("EX2E.CapturesMaladosTitle") },
        content: html,
        ok: {
          callback: (_event, _button, dialog) => ({
            spiritName:   dialog.element.querySelector("[name='spiritName']")?.value?.trim() ?? "",
            essenceRating: Number(dialog.element.querySelector("[name='essenceRating']")?.value ?? 1),
          })
        }
      });
      if (result?.spiritName) {
        await actor.createEmbeddedDocuments("Item", [{
          name:   result.spiritName,
          type:   "malados",
          system: { spiritName: result.spiritName, essenceRating: result.essenceRating }
        }]);
        ui.notifications.info(game.i18n.format("EX2E.MaladosCaptured", { name: result.spiritName }));
      }
    }

    // M73 — Transfer a held malados to a Circle ally.
    if (!turningOff && sys.transfersMalados) {
      const maladosItems = actor.items.filter(i => i.type === "malados");
      if (maladosItems.length === 0) {
        ui.notifications.warn(game.i18n.localize("EX2E.NoMaladosFound"));
      } else {
        const circleFolder = game.folders.find(f => f.flags?.exalted2e?.theCircle === true);
        const allies = circleFolder
          ? game.actors.filter(a => a.folder?.id === circleFolder.id && a.id !== actor.id)
          : [];
        if (allies.length === 0) {
          ui.notifications.warn(game.i18n.localize("EX2E.NoCircleAlliesFound"));
        } else {
          const maladosRadio = maladosItems.map(m =>
            `<label><input class="ex2e-radio" type="radio" name="maladosId" value="${m.id}"> ${m.name} (Ess ${m.system.essenceRating})</label>`
          ).join("");
          const allyRadio = allies.map(a =>
            `<label><input class="ex2e-radio" type="radio" name="allyId" value="${a.id}"> ${a.name}</label>`
          ).join("");
          const result = await ex2ePrompt({
            window:  { title: game.i18n.localize("EX2E.TransfersMaladosTitle") },
            content: `<p><b>${game.i18n.localize("EX2E.SelectMaladosPrompt")}</b></p>
              <form class="ex2e-choice-list">${maladosRadio}</form>
              <hr>
              <p><b>${game.i18n.localize("EX2E.SelectAllyPrompt")}</b></p>
              <form class="ex2e-choice-list">${allyRadio}</form>`,
            ok: {
              callback: (_event, _button, dialog) => ({
                maladosId: dialog.element.querySelector("input[name='maladosId']:checked")?.value ?? null,
                allyId:    dialog.element.querySelector("input[name='allyId']:checked")?.value ?? null,
              })
            }
          });
          if (result?.maladosId && result?.allyId) {
            const malados = actor.items.get(result.maladosId);
            const targetAlly = game.actors.get(result.allyId);
            if (malados && targetAlly) {
              await relayCreateItems(targetAlly, [{
                name:   malados.name,
                type:   "malados",
                system: foundry.utils.deepClone(malados.system),
              }]);
              await malados.delete();
              ui.notifications.info(game.i18n.format("EX2E.MaladosTransferred", { name: malados.name, target: targetAlly.name }));
            }
          }
        }
      }
    }

    // M74 — Grant a temporary Background to a Circle ally (teardown via tracking AE on caster).
    if (!turningOff && sys.grantsBackground) {
      const circleFolder = game.folders.find(f => f.flags?.exalted2e?.theCircle === true);
      const allies = circleFolder
        ? game.actors.filter(a => a.folder?.id === circleFolder.id && a.id !== actor.id)
        : [];
      if (allies.length === 0) {
        ui.notifications.warn(game.i18n.localize("EX2E.NoCircleAlliesFound"));
      } else {
        const allyRadio = allies.map(a =>
          `<label><input class="ex2e-radio" type="radio" name="allyId" value="${a.id}"> ${a.name}</label>`
        ).join("");
        const result = await ex2ePrompt({
          window:  { title: game.i18n.localize("EX2E.GrantBackgroundTitle") },
          content: `<p><b>${game.i18n.localize("EX2E.SelectAllyPrompt")}</b></p>
            <form class="ex2e-choice-list">${allyRadio}</form>
            <hr>
            <div class="ex2e-field">
              <label>${game.i18n.localize("EX2E.BackgroundName")}</label>
              <input type="text" name="bgName">
            </div>
            <div class="ex2e-row">
              <label>${game.i18n.localize("EX2E.Rating")}</label>
              <input class="ex2e-input-xs" type="number" name="rating" value="1" min="1" max="5">
            </div>`,
          ok: {
            callback: (_event, _button, dialog) => ({
              allyId: dialog.element.querySelector("input[name='allyId']:checked")?.value ?? null,
              bgName: dialog.element.querySelector("[name='bgName']")?.value?.trim() ?? "",
              rating: Number(dialog.element.querySelector("[name='rating']")?.value ?? 1),
            })
          }
        });
        if (result?.allyId && result?.bgName) {
          const targetAlly = game.actors.get(result.allyId);
          if (targetAlly) {
            // The id is chosen here: a create relayed to the GM returns nothing to read it from.
            const bgItemId = foundry.utils.randomID();
            await relayCreateItems(targetAlly, [{
              _id:    bgItemId,
              name:   result.bgName,
              type:   "background",
              system: { value: result.rating },
              flags:  { exalted2e: { charmGranted: true, charmId: this.id, casterActorId: actor.id } }
            }]);
            // Tracking AE on the caster — charmSource links it to _removeCharmWeaponArtifacts
            await actor.createEmbeddedDocuments("ActiveEffect", [{
              name:   game.i18n.format("EX2E.GrantedBackgroundTracking", { target: targetAlly.name }),
              disabled: true,
              flags:  {
                exalted2e: {
                  charmSource: this.id,
                  grantedBackgroundRef: { targetActorId: targetAlly.id, backgroundItemId: bgItemId }
                }
              }
            }]);
            ui.notifications.info(game.i18n.format("EX2E.BackgroundGranted", { name: result.bgName, target: targetAlly.name }));
          }
        }
      }
    }

    // M75 — Bind an NPC companion; track via charmSource AE; dismiss token on deactivation.
    if (!turningOff && sys.linksNpcCompanion) {
      const npcs = game.actors.filter(a => a.type === "npc");
      if (npcs.length === 0) {
        ui.notifications.warn(game.i18n.localize("EX2E.NoNpcsFound"));
      } else {
        const opts = npcs.map(a => `<option value="${a.id}">${a.name}</option>`).join("");
        const pickedId = await ex2ePrompt({
          window:  { title: game.i18n.localize("EX2E.LinkNpcTitle") },
          content: `<p>${game.i18n.localize("EX2E.LinkNpcPrompt")}</p>
            <div class="ex2e-field"><select name="npcId">${opts}</select></div>`,
          ok: {
            callback: (_event, _button, dialog) =>
              dialog.element.querySelector("select[name='npcId']")?.value ?? null
          }
        });
        if (pickedId) {
          const companion = game.actors.get(pickedId);
          if (companion) {
            await actor.createEmbeddedDocuments("ActiveEffect", [{
              name:     game.i18n.format("EX2E.LinkedNpcTracking", { name: companion.name }),
              disabled: true,
              flags:    { exalted2e: { charmSource: this.id, linkedNpcActorId: pickedId } }
            }]);
            ui.notifications.info(game.i18n.format("EX2E.NpcLinked", { name: companion.name }));
          }
        }
      }
    }

    // Restore peripheral motes before the mastery AE is deleted by cleanup.
    if (turningOff && isToggleable && sys.excellency === "infiniteMastery") {
      const ae = actor.effects.find(
        e => e.flags?.exalted2e?.charmSource === this.id
          && "masteryCommitment" in (e.flags?.exalted2e ?? {})
      );
      const f = ae?.flags?.exalted2e ?? {};
      // The commitment returns to the pool it came from; the base cost returns to peripheral.
      const commitPool = f.masteryPool === "personal" ? "personal" : "peripheral";
      const restore = {};
      const addBack = (key, amount) => {
        if (!(amount > 0)) return;
        const pool = actor.system.motes[key];
        const base = restore[`system.motes.${key}.value`] ?? pool.value ?? 0;
        restore[`system.motes.${key}.value`] = Math.min(pool.max ?? 0, base + amount);
      };
      addBack(commitPool, f.masteryCommitment ?? 0);
      addBack("peripheral", f.baseCostMotes ?? 0);
      if (Object.keys(restore).length) await actor.update(restore);
    }

    // Remove all charmSource AEs + weapons when any sustained charm toggles off.
    if (turningOff && isToggleable) {
      const myUid = sys.charmUid;
      if (myUid) {
        const enhancementAEs = actor.effects.filter(
          e => e.flags?.exalted2e?.enhancesCharmUid === myUid && e.flags?.exalted2e?.synthAE
        );
        for (const ae of enhancementAEs) await ae.delete();
      }
      await this._removeCharmWeaponArtifacts();
    }

    // Weapon-like attack side effects — only when the Attack tab is enabled.
    if (sys.attack?.enabled) {
      if (turningOff) {
        // already handled above
      } else if (sys.duration === "instant") {
        // Fire the attack roll right now using a transient weapon. The
        // attack card snapshots stats, so deleting the temp weapon
        // afterwards doesn't affect downstream resolution.
        await this._rollCharmInstantAttack({ extraDice: cooperation?.bonusDice ?? 0 });
        ledger.rolledInstant = true;
      } else {
        await this._spawnCharmWeaponArtifacts();
        ledger.spawnedWeapon = true;
      }
    }

    // Sustained perfect defense AE — create on toggle-on, delete on toggle-off.
    // Only wired for toggleable (oneScene / indefinite) charms; instant charms
    // are resolved immediately through the Step 2 dialog.
    if (sys.perfectDefenseType && isToggleable) {
      if (turningOff) {
        const pdAE = actor.effects.find(
          e => e.flags?.exalted2e?.sustainedPerfectDefense && e.flags?.exalted2e?.charmSource === this.id
        );
        if (pdAE) await pdAE.delete();
      } else {
        const _raPD = initialRemainingActions(sys.duration);
        await actor.createEmbeddedDocuments("ActiveEffect", [{
          name:     `${game.i18n.localize("EX2E.PerfectDefense")} — ${this.name}`,
          img:      this.img ?? "icons/magic/defensive/shield-barrier-glowing-blue.webp",
          flags:    { exalted2e: { sustainedPerfectDefense: { type: sys.perfectDefenseType }, charmSource: this.id, charmDuration: sys.duration, ...(_raPD !== null ? { remainingActions: _raPD } : {}) } },
          disabled: false,
          transfer: false
        }]);
      }
    }

    // Toggle active state for sustained Charms
    if (isToggleable) {
      // Long-duration charms commit the motes they cost until they turn off.
      const _commitPlan = planCommitmentOnActivate({
        duration: sys.duration, marker: !!(_costParsed?.committed || _costParsed?.moteVar?.committed),
        breakdown: ledger.moteBreakdown, turningOff, stackable: isStackable,
        wasActive: !!sys.active, current: this.flags?.exalted2e?.committedMotes ?? null
      });
      const _commitUpdate = commitmentFlagUpdate(_commitPlan);
      if (_commitPlan.committed) ledger.committed = _commitPlan.committed;
      if (_commitPlan.released)  ledger.releasedCommitted = _commitPlan.released;
      if (isStackable) {
        const newCount = (sys.stackCount ?? 0) + 1;
        const updates  = { "system.stackCount": newCount, ..._commitUpdate };
        if (!sys.active) updates["system.active"] = true;
        await this.update(updates);
        ledger.toggledOn  = !sys.active;  // true only on the first stack
        ledger.stackedOn  = !!sys.active; // true when adding to an existing stack
        ledger.toggledOff = false;
      } else {
        await this.update({ "system.active": !sys.active, ..._commitUpdate });
        ledger.toggledOn  = !turningOff;
        ledger.toggledOff = turningOff;
        ledger.stackedOn  = false;
      }
    }

    if (!turningOff && (sys.charmType === "simple" || sys.charmType === "shintai") && (sys.dvPenalty ?? 0) < 0) {
      await actor.applyDVPenalty("all", Math.abs(sys.dvPenalty), {
        label: this.name,
        icon:  this.img
      });
    }

    if (!turningOff && sys.targetEffect?.enabled && sys.targetEffect.trigger === "onActivate") {
      const targetActor = explicitTargetActor ?? game.user.targets.first()?.actor;
      if (targetActor) {
        await relayActorOp(targetActor, "applyCharmTargetEffect", { effect: sys.targetEffect }, () => targetActor.applyCharmTargetEffect(sys.targetEffect));
      }
    }

    if (!turningOff && sys.targetPenalty?.enabled && sys.charmType !== "supplemental") {
      const targetActor = explicitTargetActor ?? game.user.targets.first()?.actor;
      if (targetActor) {
        const rollData = actor.getRollData?.() ?? {};
        const rawAmount = sys.targetPenalty.amountFormula
          ? evaluateCharmFormula(sys.targetPenalty.amountFormula, rollData, sys.targetPenalty.amount ?? 0)
          : (sys.targetPenalty.amount ?? 0);
        const penaltyValue = Math.abs(Math.min(0, rawAmount));
        if (penaltyValue > 0) {
          const type = SCOPE_TO_TYPE[sys.targetPenalty.scope] ?? "all";
          const _penaltyDuration = sys.targetPenalty.duration ?? "oneScene";
          const _raTP = initialRemainingActions(_penaltyDuration);
          const _penaltyEffects = [{
            name:     this.name,
            img:      this.img ?? "icons/svg/regen.svg",
            disabled: false,
            transfer: false,
            flags:    { exalted2e: { internalPenalty: { type, value: penaltyValue }, charmDuration: _penaltyDuration, ...(_raTP !== null ? { remainingActions: _raTP } : {}) } }
          }];
          await relayActorOp(targetActor, "createEffects", { effects: _penaltyEffects }, () => targetActor.createEmbeddedDocuments("ActiveEffect", _penaltyEffects));
        }
      }
    }

    if (!turningOff && sys.healingRoll?.enabled) {
      const { ExaltedRoll } = await import("../rolls/exalted-roll.mjs");
      const rollData = actor.getRollData?.() ?? {};
      const poolSize = Math.max(0, evaluateCharmFormula(sys.healingRoll.pool, rollData, 0));
      const result = await ExaltedRoll.rollPool(actor, {
        pool:     poolSize,
        flavor:   game.i18n.localize("EX2E.HealingRoll"),
        category: "all",
      });
      const bonus = sys.healingRoll.bonus
        ? evaluateCharmFormula(sys.healingRoll.bonus, rollData, 0)
        : 0;
      const total = Math.max(0, result.successes + bonus);
      const healTarget = sys.healingRoll.target === "target"
        ? (explicitTargetActor ?? game.user.targets.first()?.actor ?? actor)
        : actor;
      if (total > 0) await relayActorOp(healTarget, "healDamage", { amount: total }, () => healTarget.healDamage(total));
    }

    // M48 — Virtue roll trigger: auto-roll a Virtue pool when this charm activates
    if (!turningOff && sys.virtueRollTrigger?.enabled) {
      const { ExaltedRoll } = await import("../rolls/exalted-roll.mjs");
      const virtue       = sys.virtueRollTrigger.virtue ?? "valor";
      const virtueRating = actor.system.virtues?.[virtue]?.dotRating ?? 0;
      const difficulty   = sys.virtueRollTrigger.difficulty ?? 1;
      const virtueLabel  = game.i18n.localize(`EX2E.Virtue${virtue.charAt(0).toUpperCase() + virtue.slice(1)}`);
      await ExaltedRoll.rollPool(actor, {
        pool:     Math.max(1, virtueRating),
        flavor:   game.i18n.format("EX2E.VirtueRollFlavor", { virtue: virtueLabel, difficulty }),
        category: "all",
      });
    }

    // Step B — effect merging: build proxy charm carrying merged system
    let _proxyCharm = this;
    if (!turningOff) {
      if (_passiveTiers.length > 0 || _selectedActiveTier !== null) {
        const _baseSysData = this.system.toObject?.() ?? foundry.utils.deepClone(this.system);
        const _mergedSystem = _me(_baseSysData, _passiveTiers, _selectedActiveTier, actor.getRollData?.() ?? {});
        _proxyCharm = { id: this.id, name: this.name, img: this.img, effects: this.effects, system: _mergedSystem };
      }
    }

    if (!turningOff && sys.duration === "permanent") {
      const { applyCharmAEs } = await import("../combat/form-charms.mjs");
      // Enhancing charms defer their AEs to when the base charm activates.
      if (!sys.enhancesCharmUid || actor.items.some(
        i => i.type === "charm" && i.system?.charmUid === sys.enhancesCharmUid && i.system?.active
      )) {
        await applyCharmAEs(actor, _proxyCharm, this.getRollData?.() ?? {});
      }
    }

    if (!turningOff && isToggleable) {
      const { applyCharmAEs } = await import("../combat/form-charms.mjs");
      await applyCharmAEs(actor, _proxyCharm, this.getRollData?.() ?? {});
      // Also apply synth AEs for permanent charms that enhance this charm.
      const myUid = sys.charmUid;
      if (myUid) {
        const enhancingCharms = actor.items.filter(
          i => i.type === "charm" && i.system?.enhancesCharmUid === myUid
        );
        for (const enhancer of enhancingCharms) {
          await applyCharmAEs(actor, enhancer, enhancer.getRollData?.() ?? {});
        }
      }
    }

    if (!turningOff) {
      if (ledgerBucket !== null) {
        ledgerBucket.push({ charmId: this.id, charmName: this.name, charmImg: this.img, actorId: actor.id, ledger });
      } else if (!skipChatCard) {
        await this.sendToChat({ activation: ledger, flow });
      }
    }

    // Blasphemy alert: notify GM when an Infernal activates a Blasphemy charm.
    if (!turningOff
        && (this.system.keywords ?? []).includes("Blasphemy")
        && actor.system.exaltType === "infernal") {
      const { postBlasphemyAlert } = await import("../rolls/blasphemy.mjs");
      await postBlasphemyAlert(actor, this);
    }

    return true;
  }

  /**
   * Cast this spell on the owning actor: soft-check initiation against the
   * spell's circle, spend motes / willpower / health / XP via the shared
   * activation ledger, and post the chat card with a Reverse button.
   *
   * Initiation is informational only — a toast fires when the caster's
   * initiation is below the spell's circle, but casting continues
   * (homebrew / rules-of-cool, and matches the prereq soft-warn pattern).
   *
   * @deprecated The system's UI now routes spell casts through the
   * RAW-correct shaping pipeline (`castSpellFlow` in
   * `module/ui/cast-spell-flow.mjs`) — Speed-5 shape × N circles, mote
   * commitment with refund-on-interrupt, Cast Sorcery action,
   * tradition-correct chat card. This legacy immediate-cast method is
   * preserved for user-written macros that may still reference
   * `actor.items.get(id).castSpell()`. Prefer the new flow for
   * everything else.
   *
   * @returns {Promise<boolean>} true if the cast succeeded, false if the
   *                             user aborted an XP confirmation or motes
   *                             couldn't cover the cost.
   */
  async castSpell() {
    if (this.type !== "spell") return false;
    const actor = this.actor;
    if (!actor) return false;

    const sys = this.system;

    const tradKey    = sys.tradition === "necromancy" ? "necromancy" : "sorcery";
    const initiation = Number(actor.system?.[tradKey]?.initiation ?? 0);
    if (initiation < sys.circle) {
      ui.notifications.warn(game.i18n.format("EX2E.SpellInitiationWarning", {
        spell:    this.name,
        required: sys.circle,
        current:  initiation
      }));
    }

    const ledger = await this._spendActivationCosts(sys.cost ?? {});
    if (!ledger) return false;

    await this.sendToChat({ activation: ledger });
    return true;
  }

  /**
   * Shared activation-cost resolver for charms and spells. Spends in a
   * fixed order (XP confirmation → motes → willpower → health → XP) and
   * returns a ledger the chat card's Reverse button can undo field-by-
   * field. Returns null on any hard failure (user cancelled XP confirm,
   * motes couldn't be paid); partial spends are not possible — every
   * mutation here is contingent on the whole chain succeeding.
   *
   * Charm-only ledger flags (toggledOn/Off, spawnedWeapon, rolledInstant)
   * are added by the caller since they're attack-block / sustain
   * bookkeeping; this helper only handles the pure resource side.
   *
   * @param {object} cost  The item's `system.cost` object.
   * @param {object} [opts]
   * @param {string} [opts.motePool="peripheral"]   Which pool motes come from.
   * @param {boolean}[opts.skipXpConfirm=false]     Skip the XP confirmation.
   * @param {number} [opts.motesOverride]           If provided, replaces cost.motes entirely
   *                                                (already includes any surcharge).
   * @returns {Promise<object|null>} Ledger, or null on abort/failure.
   */

  /**
   * True when this charm may draw from the Overdrive pool.
   * Overdrive motes can only fund offensive charms (attack supplements / reflexive attack steps).
   */
  _isCharmOffensive() {
    const sys = this.system;
    if (sys.attackBonus?.enabled) return true;
    if (Array.isArray(sys.steps) && sys.steps.length > 0) return true;
    return false;
  }

  async _spendActivationCosts(cost, { motePool = "peripheral", skipXpConfirm = false, motesOverride, gossamerOverride, allowOverdrive = true } = {}) {
    const actor = this.actor;
    if (!actor) return null;

    const {
      moteCost, willpowerCost, bashingCost, lethalCost, aggravatedCost, xpCost, gossamerCost: _gossamerBase
    } = normalizeCost(cost, { motesOverride });

    const gossamerCost = gossamerOverride !== undefined ? gossamerOverride : _gossamerBase;

    const ledger = {
      moteBreakdown: null,
      willpower:     0,
      bashing:       0,
      lethal:        0,
      aggravated:    0,
      xp:            0,
      gossamer:      0
    };

    // XP is irrecoverable in-world — confirm before touching anything.
    if (!skipXpConfirm && xpCost > 0) {
      const confirmed = await ex2eConfirm({
        title: game.i18n.localize("EX2E.CharmXPConfirmTitle"),
        body: `<p>${game.i18n.format("EX2E.CharmXPConfirmBody", {
          name: this.name, xp: xpCost
        })}</p>`,
        yes: game.i18n.localize("EX2E.Confirm"), yesIcon: "fa-solid fa-check",
        no:  game.i18n.localize("EX2E.Cancel"),  noIcon:  "fa-solid fa-xmark"
      });
      if (!confirmed) return null;
    }

    // Flaw of Invulnerability selection: fires when hasFoi=true and cost includes XP.
    if (this.system?.hasFoi && xpCost > 0) {
      const allOptions = game.exalted2e.EX2E.foiTypes[actor.system.exaltType] ?? [];
      const owned      = new Set((this.system.flawsOfInvulnerability ?? []).map(f => f.type));
      const available  = allOptions.filter(o => !owned.has(o.key));

      let newEntry = null;
      if (allOptions.length === 0) {
        const customLabel = await ex2ePrompt({
          window:  { title: game.i18n.localize("EX2E.FoiCustomLabel") },
          content: `<div class="ex2e-field"><label>${game.i18n.localize("EX2E.FoiCustomLabel")}</label>
                    <input type="text" name="result" value="" autofocus></div>`,
          ok: { label: game.i18n.localize("EX2E.Confirm"), icon: "fa-solid fa-check" }
        });
        if (!customLabel) return null;
        newEntry = { type: "custom", label: String(customLabel) };
      } else if (available.length === 0) {
        await foundry.applications.api.DialogV2.alert({
          window:  { title: game.i18n.localize("EX2E.FlawsOfInvulnerability") },
          content: `<p>${game.i18n.localize("EX2E.FoiAllOwned")}</p>`,
        });
        return null;
      } else {
        const options = available.map(o => `<option value="${o.key}">${o.label}</option>`).join("");
        const selectedKey = await ex2ePrompt({
          window:  { title: game.i18n.localize("EX2E.FoiSelectPrompt") },
          content: `<div class="ex2e-field"><label>${game.i18n.localize("EX2E.FoiSelectPrompt")}</label>
                    <select name="result">${options}</select></div>`,
          ok: { label: game.i18n.localize("EX2E.Confirm"), icon: "fa-solid fa-check" }
        });
        if (!selectedKey) return null;
        const opt = available.find(o => o.key === selectedKey);
        newEntry = { type: opt.key, label: opt.label };
      }

      const existing = this.system.flawsOfInvulnerability ?? [];
      await this.update({ "system.flawsOfInvulnerability": [...existing, newEntry] });
    }

    // Motes (spendMotes returns per-pool breakdown on success, null if pools can't cover).
    if (moteCost > 0) {
      const breakdown = await actor.spendMotes(moteCost, motePool, { allowOverdrive });
      if (!breakdown) return null;
      ledger.moteBreakdown = breakdown;
    }

    // Willpower.
    if (willpowerCost > 0) {
      const currentWp = Number(actor.system.willpower?.value) || 0;
      await actor.update({
        "system.willpower.value": Math.max(0, currentWp - willpowerCost)
      });
      ledger.willpower = willpowerCost;
    }

    // Gossamer (Fair Folk).
    if (gossamerCost > 0) {
      const currentG = Number(actor.system.gossamer?.value) || 0;
      await actor.update({
        "system.gossamer.value": Math.max(0, currentG - gossamerCost)
      });
      ledger.gossamer = gossamerCost;
    }

    // Health costs — sequential so wound-cap / incapacitation runs per bucket.
    if (bashingCost    > 0) { await actor.applyDamage(bashingCost,    "bashing");    ledger.bashing    = bashingCost; }
    if (lethalCost     > 0) { await actor.applyDamage(lethalCost,     "lethal");     ledger.lethal     = lethalCost; }
    if (aggravatedCost > 0) { await actor.applyDamage(aggravatedCost, "aggravated"); ledger.aggravated = aggravatedCost; }

    // XP last.
    if (xpCost > 0) {
      const currentXp = Number(actor.system.experience?.value) || 0;
      await actor.update({
        "system.experience.value": Math.max(0, currentXp - xpCost)
      });
      ledger.xp = xpCost;
    }

    return ledger;
  }

  /**
   * Prompt the player to choose how much Gossamer to spend for an Xg cost.
   * Returns the total gossamer to spend (fixed base + chosen variable amount),
   * or null if cancelled.
   *
   * @param {ParsedCost} parsed  Pre-parsed result of parseCostFormula(cost.formula).
   * @returns {Promise<number|null>}
   */
  async _resolveVariableGossamerCost(parsed) {
    if (!parsed?.gossamerVar) return parsed?.gossamer ?? 0;
    const actor   = this.actor;
    const current = actor?.system?.gossamer?.value ?? 0;
    const result  = await ex2eWait({
      window:  { title: game.i18n.format("EX2E.VariableGossamerPromptTitle", { name: this.name }) },
      content: `<div>
        <p>${game.i18n.localize("EX2E.SelectGossamerPrompt")}</p>
        <div class="ex2e-row">
          <label>${game.i18n.localize("EX2E.Gossamer")}</label>
          <input class="ex2e-input-xs" type="number" name="gossamer" value="1" min="0" max="${current}">
        </div>
      </div>`,
      buttons: [
        { action: "confirm", label: game.i18n.localize("EX2E.Confirm"), default: true,
          callback: (_ev, _btn, dialog) => {
            const v = parseInt(dialog.element.querySelector("input[name=gossamer]")?.value ?? "0", 10);
            return Math.max(0, isNaN(v) ? 0 : v);
          }
        },
        { action: "cancel", label: game.i18n.localize("EX2E.Cancel") }
      ],
      rejectClose: false
    });
    if (result == null || result === "cancel") return null;
    return (parsed.gossamer ?? 0) + result;
  }

  /**
   * Open DialogV2 prompts to resolve a variable mote cost at activation time.
   *
   * Surcharge pre-step: if parsed.surcharge is set, offer surcharge options first.
   * MoteVar step: if parsed.moteVar is set, open the appropriate picker.
   * Returns { motes, surchargeExtra } on success, or null if cancelled.
   * surchargeExtra is the full ParsedCost of the chosen surcharge option (for non-mote spend),
   * or null if no surcharge was taken.
   *
   * @param {object}     cost    The charm's system.cost object (has formula field).
   * @param {ParsedCost} parsed  Pre-parsed result of parseCostFormula(cost.formula).
   * @returns {Promise<{motes:number, surchargeExtra:ParsedCost|null}|null>}
   */
  async _resolveVariableMoteCost(cost, parsed, { skipMoteVar = false } = {}) {
    if (!parsed) parsed = parseCostFormula(cost?.formula ?? "");
    if (!parsed) return { motes: 0, surchargeExtra: null };

    let selectedMotes = parsed.motes;
    let surchargeExtra = null;

    // ── Surcharge pre-step ───────────────────────────────────────────────────
    if (parsed.surcharge?.length) {
      const available = parsed.surcharge.filter(o => !o.condition || o.conditionMet);
      if (available.length === 1) {
        // Single option: confirm dialog
        const opt    = available[0];
        const label  = opt.label ?? moteCostString(opt.cost);
        const prefix = opt.relative ? "+" : "";
        const confirmed = await ex2eConfirm({
          title: game.i18n.format("EX2E.SurchargeConfirmTitle", { name: this.name }),
          body:  `<p>${game.i18n.format("EX2E.SurchargeConfirmBody", { cost: prefix + label })}</p>`,
          yes: game.i18n.localize("EX2E.Confirm"), yesIcon: "fa-solid fa-check",
          no:  game.i18n.localize("EX2E.Skip"),    noIcon:  "fa-solid fa-xmark"
        });
        if (confirmed) { selectedMotes += opt.cost.motes; surchargeExtra = opt.cost; }
      } else if (available.length > 1) {
        // Multiple options: radio picker
        const rows = available.map((o, i) => {
          const prefix = o.relative ? "+" : "";
          const label  = o.label ?? moteCostString(o.cost);
          return `<label>
            <input class="ex2e-radio" type="radio" name="surcharge" value="${i}" ${i === 0 ? "checked" : ""}> ${foundry.utils.escapeHTML(prefix + label)}
          </label>`;
        }).join("");
        const optIdx = await ex2eWait({
          window:  { title: game.i18n.format("EX2E.SurchargeConfirmTitle", { name: this.name }) },
          content: `<div class="ex2e-choice-list">${rows}</div>`,
          buttons: [
            { action: "confirm", label: game.i18n.localize("EX2E.Confirm"), default: true,
              callback: (_ev, _btn, dialog) => parseInt(dialog.element.querySelector("input[name=surcharge]:checked")?.value ?? "0", 10) },
            { action: "skip", label: game.i18n.localize("EX2E.Skip") }
          ],
          rejectClose: false
        });
        if (optIdx !== null && optIdx !== "skip" && Number.isFinite(optIdx)) {
          const picked = available[optIdx];
          if (picked) { selectedMotes += picked.cost.motes ?? 0; surchargeExtra = picked.cost; }
        }
      }
    }

    // ── MoteVar picker ───────────────────────────────────────────────────────
    const { moteVar } = parsed;
    if (!moteVar || skipMoteVar) return { motes: selectedMotes, surchargeExtra };

    if (moteVar.type === "tiered") {
      const tierRows = moteVar.tiers.map((t, i) =>
        `<label>
          <input class="ex2e-radio" type="radio" name="tier" value="${i}" ${i === 0 ? "checked" : ""}> ${foundry.utils.escapeHTML(t.label || String(t.moteCost) + "m")} (${t.moteCost}m)
        </label>`
      ).join("");
      const tierId = await ex2eWait({
        window:  { title: game.i18n.format("EX2E.VariableMotePromptTitle", { name: this.name }) },
        content: `<div><p>${game.i18n.localize("EX2E.SelectTierPrompt")}</p><div class="ex2e-choice-list">${tierRows}</div></div>`,
        buttons: [
          { action: "confirm", label: game.i18n.localize("EX2E.Confirm"), default: true,
            callback: (_ev, _btn, dialog) => parseInt(dialog.element.querySelector("input[name=tier]:checked")?.value ?? "0", 10) },
          { action: "cancel",  label: game.i18n.localize("EX2E.Cancel") }
        ],
        rejectClose: false
      });
      if (tierId == null || tierId === "cancel") return null;
      const safeId = Math.min(Math.max(0, tierId), moteVar.tiers.length - 1);
      selectedMotes = moteVar.tiers[safeId]?.moteCost ?? selectedMotes;
    }

    if (moteVar.type === "perUnit" || moteVar.type === "openEnded") {
      const isPerUnit   = moteVar.type === "perUnit";
      const rate        = isPerUnit ? moteVar.rate    : 1;
      const unitLabel   = isPerUnit ? moteVar.unit    : "mote";
      const min         = isPerUnit ? moteVar.min     : 0;
      const maxResolved = isPerUnit ? (moteVar.maxResolved ?? 0) : 0;
      const maxAttr     = maxResolved > 0 ? ` max="${maxResolved}"` : "";
      const rateN       = isPerUnit ? (moteVar.rateN ?? 1) : 1;
      const rateNote    = rateN > 1 ? ` (${rate}m per ${rateN} ${unitLabel})` : ` (${rate}m/${unitLabel})`;

      const units = await ex2eWait({
        window:  { title: game.i18n.format("EX2E.VariableMotePromptTitle", { name: this.name }) },
        content: `<div>
          <p>${game.i18n.format("EX2E.SelectUnitsPrompt", { unit: foundry.utils.escapeHTML(unitLabel), cost: rate })}${rateNote}</p>
          <div class="ex2e-row">
            <label>${foundry.utils.escapeHTML(unitLabel)}</label>
            <input class="ex2e-input-xs" type="number" name="units" value="${min}" min="${min}"${maxAttr}>
          </div>
        </div>`,
        buttons: [
          { action: "confirm", label: game.i18n.localize("EX2E.Confirm"), default: true,
            callback: (_ev, _btn, dialog) => {
              const v = parseInt(dialog.element.querySelector("input[name=units]")?.value ?? String(min), 10);
              return Math.max(min, isNaN(v) ? min : v);
            }
          },
          { action: "cancel", label: game.i18n.localize("EX2E.Cancel") }
        ],
        rejectClose: false
      });
      if (units == null || units === "cancel") return null;
      // For perUnit: cost += floor(units / rateN) * rate
      // For openEnded: cost += units (extra motes spent)
      selectedMotes += isPerUnit
        ? Math.floor(units / rateN) * rate
        : units;
    }

    return { motes: selectedMotes, surchargeExtra };
  }

  /**
   * Build a transient weapon item from the charm's attack block, run a full
   * attack through ExaltedRoll.rollAttack using it, then delete the item.
   * The attack card flags snapshot the mode's stats so removal is safe.
   */
  async _rollCharmInstantAttack({ extraDice = 0 } = {}) {
    const actor = this.actor;
    if (!actor) return;
    const weaponData = this._buildCharmWeaponData();
    const [weapon] = await actor.createEmbeddedDocuments("Item", [weaponData]);
    try {
      const { ExaltedRoll } = await import("../rolls/exalted-roll.mjs");
      await ExaltedRoll.rollAttack(actor, weapon.id, { modeIndex: 0, extraDice });
    } finally {
      await weapon.delete();
    }
  }

  /**
   * Spawn a persistent weapon item + a tracking ActiveEffect on the actor.
   * Both carry `flags.exalted2e.charmSource = <charmId>` so we can find and
   * remove them when the charm deactivates (or via the Effects tab).
   */
  async _spawnCharmWeaponArtifacts() {
    const actor = this.actor;
    if (!actor) return;
    // If we've already spawned for this charm (double-activation, sheet
    // re-renders, etc.), don't stack duplicates.
    const alreadySpawned = actor.items.some(
      i => i.type === "weapon" && i.getFlag("exalted2e", "charmSource") === this.id
    );
    if (alreadySpawned) return;

    const weaponData = this._buildCharmWeaponData();
    weaponData.system.equipped = true;
    await actor.createEmbeddedDocuments("Item", [weaponData]);
    await actor.createEmbeddedDocuments("ActiveEffect", [{
      name: `${this.name} — ${game.i18n.localize("EX2E.CharmWeapon")}`,
      img:  this.img || "icons/svg/sword.svg",
      flags: { exalted2e: {
        charmSource:   this.id,
        charmDuration: this.system.duration
      } },
      disabled: false,
      transfer: false
    }]);
  }

  /**
   * Find and delete every weapon / AE tagged with this charm as its source.
   * Called when the charm toggles off, is deleted, or when the tracking AE
   * is deleted manually (see exalted2e.mjs pre-delete hook).
   */
  async _removeCharmWeaponArtifacts() {
    const actor = this.actor;
    if (!actor) return;
    const weaponIds = actor.items
      .filter(i => i.type === "weapon" && i.getFlag("exalted2e", "charmSource") === this.id)
      .map(i => i.id);
    const charmAEs = actor.effects.filter(e => e.flags?.exalted2e?.charmSource === this.id);
    // M74 — Delete granted-background items on ally actors before removing the tracking AEs.
    for (const ae of charmAEs) {
      const ref = ae.flags?.exalted2e?.grantedBackgroundRef;
      if (ref?.targetActorId && ref?.backgroundItemId) {
        const targetActor = game.actors?.get(ref.targetActorId);
        const bgItem = targetActor?.items?.get(ref.backgroundItemId);
        if (bgItem) await relayDeleteItems(targetActor, [bgItem.id]);
      }
    }
    // M75 — Dismiss NPC companion tokens from the active scene.
    for (const ae of charmAEs) {
      const npcId = ae.flags?.exalted2e?.linkedNpcActorId;
      if (npcId && canvas?.scene) {
        const tokenIds = canvas.scene.tokens
          .filter(t => t.actorId === npcId)
          .map(t => t.id);
        if (tokenIds.length) {
          await canvas.scene.deleteEmbeddedDocuments("Token", tokenIds);
        }
      }
    }
    const effectIds = charmAEs.map(e => e.id);
    if (weaponIds.length) await actor.deleteEmbeddedDocuments("Item",         weaponIds);
    if (effectIds.length) await actor.deleteEmbeddedDocuments("ActiveEffect", effectIds);
  }

  /**
   * Activate this Combo: plan which owned charms will fire vs. skip,
   * show a single preflight dialog with aggregate cost + XP confirm,
   * post a header chat card, then iterate each planned charm through
   * the existing `activateCharm({ skipXpConfirm: true, via: "combo" })`
   * pipeline so each keeps its own chat card + Reverse button.
   *
   * @param {boolean} [opts.isSocialContext=false]  True when the combo fires as part of a social roll.
   * @returns {{ success: boolean, activatedCharms: ExaltedItem[] }}
   *   `success` is false if the user cancelled. Callers that only care about
   *   cancellation can test `result.success`; callers that need the charm list
   *   (e.g. social attack pipeline) read `result.activatedCharms`.
   */
  async activateCombo({ isSocialContext = false } = {}) {
    if (this.type !== "combo") return { success: false, activatedCharms: [] };
    const actor = this.actor;
    if (!actor) return { success: false, activatedCharms: [] };

    // Escape user-controlled strings (charm names, actor/combo names,
    // raw UIDs) before they land in dialog / chat HTML.
    const esc = s => String(s ?? "").replace(/[&<>"']/g, c =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]));

    // Resolve charmUids → owned charms by stable UID.
    const byUid = new Map();
    for (const i of actor.items) {
      if (i.type !== "charm") continue;
      const uid = i.system?.charmUid;
      if (uid) byUid.set(uid, i);
    }

    const planned  = [];  // { charm }
    const skipped  = [];  // { charm }
    const missing  = [];  // { uid }

    for (const uid of (this.system.charmUids ?? [])) {
      const charm = byUid.get(uid);
      if (!charm) { missing.push({ uid }); continue; }
      const isToggleable = charm.system?.duration !== "instant" && charm.system?.duration !== "permanent";
      if (isToggleable && charm.system?.active) {
        skipped.push({ charm });
      } else {
        planned.push({ charm });
      }
    }

    // Aggregate cost totals over the planned set.
    const total = { motes: 0, willpower: 0, bashing: 0, lethal: 0, aggravated: 0, xp: 0 };
    for (const { charm } of planned) {
      const c = charm.system?.cost ?? {};
      total.motes      += (Number(c.motes) || 0) + getOutOfAspectSurcharge(actor, charm) + getForeignCharmSurcharge(actor, charm) + getCelestialMASurcharge(actor, charm);
      total.willpower  += Number(c.willpower)        || 0;
      total.bashing    += Number(c.bashingHealth)    || 0;
      total.lethal     += Number(c.lethalHealth)     || 0;
      total.aggravated += Number(c.aggravatedHealth) || 0;
      total.xp         += Number(c.xp)               || 0;
    }

    // Flaw of Invulnerability surcharge: +2 WP when the combo has a Form-type
    // charm and at least one charm with repurchased FoI entries.
    const allComboCharms = [
      ...planned.map(p => p.charm),
      ...skipped.map(s => s.charm),
    ];
    const foiSurcharge = computeFoiSurcharge(allComboCharms);
    total.willpower += foiSurcharge;

    // Build the preflight body.
    const sectionList = (items, mapFn) =>
      items.length ? `<ul class="ex2e-list">${items.map(mapFn).join("")}</ul>` : "";
    const costBits = [];
    if (total.motes)      costBits.push(`${total.motes}m`);
    if (total.willpower)  costBits.push(`${total.willpower}wp`);
    if (total.bashing)    costBits.push(`${total.bashing}b`);
    if (total.lethal)     costBits.push(`${total.lethal}l`);
    if (total.aggravated) costBits.push(`${total.aggravated}a`);
    if (total.xp)         costBits.push(`${total.xp}xp`);
    const costLine = costBits.length ? costBits.join(", ") : "—";
    const foiNote  = foiSurcharge > 0
      ? `<p class="foi-surcharge-note"><em>${game.i18n.localize("EX2E.FoiSurcharge")}: +2wp</em></p>`
      : "";

    const charmCost = (charm) => {
      const c = charm.system?.cost ?? {};
      const surcharge = getOutOfAspectSurcharge(actor, charm) + getForeignCharmSurcharge(actor, charm) + getCelestialMASurcharge(actor, charm);
      const bits = [];
      const motes = (Number(c.motes) || 0) + surcharge;
      if (motes)              bits.push(`${motes}m`);
      if (c.willpower)        bits.push(`+${c.willpower}wp`);
      if (c.bashingHealth)    bits.push(`${c.bashingHealth}b`);
      if (c.lethalHealth)     bits.push(`${c.lethalHealth}l`);
      if (c.aggravatedHealth) bits.push(`${c.aggravatedHealth}a`);
      if (c.xp)               bits.push(`${c.xp}xp`);
      return bits.length ? ` (${bits.join(" ")})` : "";
    };

    const content = `
      ${planned.length ? `<h4>${game.i18n.localize("EX2E.ComboPreflightWillActivate")}</h4>${
        sectionList(planned, ({ charm }) =>
          `<li>${esc(charm.name)}${charmCost(charm)}</li>`)
      }` : ""}
      ${skipped.length ? `<h4>${game.i18n.localize("EX2E.ComboPreflightAlreadyActive")}</h4>${
        sectionList(skipped, ({ charm }) =>
          `<li>${esc(charm.name)}</li>`)
      }` : ""}
      ${missing.length ? `<h4>${game.i18n.localize("EX2E.ComboPreflightMissing")}</h4>${
        sectionList(missing, ({ uid }) =>
          `<li title="${esc(uid)}">${game.i18n.localize("EX2E.ComboBroken")}</li>`)
      }` : ""}
      ${planned.length === 0
        ? `<p><em>${game.i18n.localize("EX2E.ComboPreflightNothingToDo")}</em></p>`
        : `<p><strong>${game.i18n.localize("EX2E.ComboPreflightTotal")}:</strong> ${costLine}</p>`}
      ${foiNote}
    `;

    const confirmed = await ex2eConfirm({
      title: game.i18n.format("EX2E.ComboPreflightTitle", { name: this.name }),
      body:  content,
      yes: game.i18n.localize("EX2E.ComboActivate"), yesIcon: "fa-solid fa-bolt",
      no:  game.i18n.localize("EX2E.Cancel"),        noIcon:  "fa-solid fa-xmark"
    });
    if (!confirmed) return { success: false, activatedCharms: [] };

    // Fire each planned charm; collect ledgers for the consolidated activation card.
    const activationBucket = [];
    for (const { charm } of planned) {
      await charm.activateCharm({ skipXpConfirm: true, via: "combo", ledgerBucket: activationBucket });
    }

    const hasObviousCharm = planned.some(({ charm }) =>
      charm.system?.keywords?.includes("Obvious")
    );

    if (activationBucket.length > 0) {
      await sendCombinedActivationCard(actor, activationBucket, {
        title:          game.i18n.format("EX2E.ComboHeaderMessage", { actor: actor.name, name: this.name }),
        isSocialContext,
        isObvious:      hasObviousCharm,
      });
    }

    const activatedIds = new Set(activationBucket.map(e => e.charmId));
    return { success: true, activatedCharms: planned.filter(({ charm }) => activatedIds.has(charm.id)).map(({ charm }) => charm) };
  }

  /** Shape the charm's attack config into a weapon item's creation data. */
  _buildCharmWeaponData() {
    return buildCharmWeaponData({
      attack:   this.system.attack,
      name:     this.name,
      img:      this.img,
      id:       this.id,
      duration: this.system.duration,
      rollData: this.actor?.getRollData?.() ?? {}
    });
  }

  /**
   * Send this item's description as a chat message.
   *
   * @param {object} [options]
   * @param {object} [options.activation] Ledger of what a charm activation
   *   spent / toggled, stamped onto the message's flags so the card's
   *   Reverse button can undo it later. Shape:
   *     { moteBreakdown, willpower, toggledOn, toggledOff,
   *       spawnedWeapon, rolledInstant }
   */
  async sendToChat({ activation = null, flow = null } = {}) {
    // Only a charm activation can go ephemeral. Posting an item to chat on purpose stays a chat card.
    if (!activation || this.type !== "charm" || !this.actor) return this._postItemCard({ activation });
    return presentOrLegacy(
      () => charmActivationFields(
        { charmId: this.id, actorId: this.actor.id, charmName: this.name, actorName: this.actor.name, ledger: activation, flow },
        { audience: liveAudience([this.actor]), t: liveFormat }),
      () => this._postItemCard({ activation })
    );
  }

  /** The chat-card path of sendToChat. Unchanged behaviour. */
  async _postItemCard({ activation = null } = {}) {
    const sys = this.system ?? {};
    const isCharm = this.type === "charm";
    const typeLabel = game.i18n.localize(CONFIG.Item?.typeLabels?.[this.type] ?? this.type);
    const templateData = {
      item:         this,
      actor:        this.actor,
      activation,
      canReverse:   !!activation && !!this.actor,
      cardFamily:   itemCardFamily(this.type),
      cardSubtitle: [this.actor?.name, typeLabel].filter(Boolean).join(" · "),
      charmTypeLabel: isCharm && sys.charmType ? game.i18n.localize(EX2E.charmTypes[sys.charmType] ?? sys.charmType) : "",
      durationLabel:  isCharm && sys.duration  ? game.i18n.localize(EX2E.durations[sys.duration] ?? sys.duration)   : "",
      hasDescription: !!String(itemDescription(this) ?? "").trim(),
    };
    const content = await foundry.applications.handlebars.renderTemplate(
      "systems/exalted2e/templates/chat/item-card.hbs",
      templateData
    );
    const speaker = this.actor
      ? ChatMessage.getSpeaker({ actor: this.actor })
      : ChatMessage.getSpeaker();

    const flags = activation
      ? { exalted2e: {
          charmActivation: {
            charmId:  this.id,
            actorId:  this.actor?.id ?? null,
            ledger:   activation,
            reversed: false
          }
        } }
      : {};
    return ChatMessage.create({ content, speaker, flags });
  }
}

/**
 * Create one consolidated activation chat card for a batch of charms that fired
 * together (combo activation or multiple supplementals in an attack dialog).
 *
 * @param {ExaltedActor} actor   The actor who activated the charms.
 * @param {object[]}     entries Array of `{ charmId, charmName, charmImg, actorId, ledger }` — one per charm.
 * @param {object}       [opts]
 * @param {string}       [opts.title=""]               Header title for the card.
 * @param {boolean}      [opts.isSocialContext=false]   True when the activation is part of a social roll.
 * @param {boolean}      [opts.isObvious=false]         True when at least one charm in the batch has the Obvious keyword.
 */
export async function sendCombinedActivationCard(actor, entries, opts = {}) {
  const resolvedTitle = opts.title || game.i18n.localize("EX2E.CombinedActivationTitle");
  return presentOrLegacy(
    () => combinedActivationFields(entries, {
      audience: liveAudience([actor]), t: liveFormat, title: resolvedTitle, actorName: actor.name, actorId: actor.id }),
    () => _postCombinedActivationCard(actor, entries, opts)
  );
}

/** The chat-card path of sendCombinedActivationCard. Unchanged behaviour. */
async function _postCombinedActivationCard(actor, entries, { title = "", isSocialContext = false, isObvious = false } = {}) {
  const processedEntries = entries.map(e => ({
    ...e, costDisplay: ledgerCostParts(e.ledger).join(", ") || "—",
  }));

  const socialSubtle = isSocialContext && !isObvious;

  const content = await foundry.applications.handlebars.renderTemplate(
    "systems/exalted2e/templates/chat/charm-activation-combined.hbs",
    { title: title || game.i18n.localize("EX2E.CombinedActivationTitle"),
      actorName: actor.name, entries: processedEntries, canReverse: processedEntries.length > 0, socialSubtle }
  );
  const speaker = ChatMessage.getSpeaker({ actor });
  const flags = {
    exalted2e: {
      charmActivation: {
        combined: true,
        actorId:  actor.id,
        entries:  entries.map(e => ({ ...e, reversed: false })),
        reversed: false
      }
    }
  };
  return ChatMessage.create({ content, speaker, flags });
}

/**
 * Resolve a charm-attack formula (e.g. `"@str + @essence / 2"`) against
 * the given actor roll-data to an integer. Plain numbers short-circuit;
 * empty strings return `fallback`. Parse / eval failures log a warning
 * and fall back as well — a broken formula shouldn't block charm use.
 */
export function evaluateCharmFormula(formula, rollData, fallback = 0) {
  if (formula === null || formula === undefined || formula === "") return fallback;
  if (typeof formula === "number") return Math.floor(formula);
  const s = String(formula).trim();
  if (s === "") return fallback;
  // Plain integer / decimal — skip Roll machinery.
  if (/^-?\d+(?:\.\d+)?$/.test(s)) return Math.floor(Number(s));
  try {
    const substituted = Roll.replaceFormulaData(s, rollData ?? {}, { missing: "0", warn: false });
    const value       = Roll.safeEval(substituted);
    return Number.isFinite(value) ? Math.floor(value) : fallback;
  } catch (err) {
    console.warn("[EX2E] Charm formula failed:", formula, err);
    return fallback;
  }
}
