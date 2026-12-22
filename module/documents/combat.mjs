import { ex2eCan } from "../helpers/permissions.mjs";
import { joinRollLabelKey } from "../helpers/combat-type.mjs";
import { aggregateJoinBattleSuccessBonusFromCharms } from "../rolls/charm-passive-math.mjs";
import { sortCombatants, computeTickFromJB } from "../combat/combat-math.mjs";
import { planCommitOther, dispatchTickAdvance } from "../combat/multi-tick.mjs";
import { payPendingStuntRewards } from "../combat/stunt-payment.mjs";
import { EX2E } from "../config.mjs";
import { sceneChangeFade } from "../combat/anima-fade.mjs";
import { decrementActionCharmsFor } from "../helpers/charm-deactivation.mjs";

/**
 * ExaltedCombat — wheel-based tick initiative for Exalted 2e.
 *
 * The wheel: `combat.currentTick` is a GM-advanced counter. Every combatant
 * has an `initiative` value equal to the tick on which their next action
 * will resolve. A combatant is:
 *   • Free            — `initiative <= currentTick && !actedThisTick`
 *   • Mid-action      — `initiative > currentTick` (committed a Speed-N
 *                       action; riding out the ticks until it completes)
 *   • Acted this tick — `actedThisTick === true` (committed on this tick,
 *                       waiting for the GM to advance the wheel)
 *
 * Join Battle rolls Wits+Awareness and plants combatants at ticks 0..6
 * based on the gap from the winner. The wheel starts at tick 0 on
 * `startCombat`, so the JB winner is free first; the GM's Next Tick button
 * frees the rest in sequence.
 *
 * Committing an action (Finish Turn) sets
 *   initiative   = currentTick + speed
 *   actedThisTick = true
 * and clears the combatant's flurry / pendingAction flags. Speed 0 keeps
 * the combatant pinned to the current tick so they become free again on
 * the very next wheel advance — this is how Move-only characters act on
 * every tick.
 */
export class ExaltedCombat extends Combat {

  /** Current wheel position (GM-advanced). */
  get currentTick() {
    return this.getFlag("exalted2e", "currentTick") ?? 0;
  }

  /**
   * Sort order (ascending = highest-priority row first):
   *   1. unacted-this-tick ahead of acted-this-tick
   *   2. lower initiative ahead of higher
   *   3. higher Dex, higher Wits, name, id
   *
   * Keeping acted combatants at the bottom of the list means
   * `combat.combatant` (which Foundry derives from the first entry after
   * sort) always lands on a still-eligible combatant while any remain.
   */
  _sortCombatants(a, b) {
    return sortCombatants(a, b);
  }

  /**
   * Override Foundry's per-combatant Roll Initiative entry point so that
   * clicking the d20 on a combatant row, or the Roll All button, funnels
   * through our Join Battle logic (Wits + Awareness, store raw successes,
   * recompute every combatant's tick relative to the current max).
   *
   * @param {string|string[]} ids  One id, or an array of combatant ids.
   */
  async rollInitiative(ids, options = {}) {
    const { ExaltedRoll } = await import("../rolls/exalted-roll.mjs");
    const idList = typeof ids === "string" ? [ids] : (Array.isArray(ids) ? ids : []);

    for (const id of idList) {
      const combatant = this.combatants.get(id);
      if (!combatant?.actor) continue;
      // Units roll Join War: (Wits + War) - Magnitude, or Wits + Awareness for a solo unit.
      if (combatant.actor.type === "unit") {
        await this._rollJoinWar(combatant, ExaltedRoll);
        continue;
      }
      const pool = this._joinBattlePoolFor(combatant.actor);
      // Join Battle is Wits + Awareness (mental category). Going through
      // rollPool means any mental-category / universal penalties (and
      // wound) are honoured on the roll.
      const result = await ExaltedRoll.rollPool(combatant.actor, {
        pool,
        flavor:   game.i18n.localize(joinRollLabelKey(this.getFlag("exalted2e", "combatType"))),
        category: "mental"
      });
      // Store both successes and the botch flag — `_recomputeTicks` forces
      // botchers onto tick 6 regardless of the usual max-theirs math.
      // M60 — joinBattleSuccessBonus adds a flat bonus from passively-active charms.
      const jbBonus = aggregateJoinBattleSuccessBonusFromCharms(combatant.actor);
      await combatant.update({
        "flags.exalted2e.joinBattleSuccesses": result.successes + jbBonus,
        "flags.exalted2e.joinBattleBotched":   !!result.botch
      });
    }

    await this._recomputeTicks();
    return this;
  }

  /** Roll Join War for a unit combatant (the commander's Wits + War, minus Magnitude). */
  async _rollJoinWar(combatant, ExaltedRoll) {
    const unit      = combatant.actor;
    const commander = unit.system?.commanderActor ?? null;
    if (!commander) {
      ui.notifications.warn(game.i18n.format("EX2E.JoinWarNoCommanderWarn", { name: unit.name }));
      return;
    }
    const { computeJoinWarPool } = await import("../rolls/mass-combat-math.mjs");
    const pool = computeJoinWarPool(
      commander, unit.system.formation ?? "unordered", unit.system.magnitude?.value ?? 0);
    const result = await ExaltedRoll.rollPool(commander, {
      pool,
      flavor:   `${game.i18n.localize("EX2E.JoinWar")}: ${unit.name}`,
      category: "mental"
    });
    await combatant.update({
      "flags.exalted2e.joinBattleSuccesses": result.successes,
      "flags.exalted2e.joinBattleBotched":   !!result.botch
    });
  }

  /**
   * Rebuild every rolled combatant's tick so the highest JB successes sits
   * at tick 0 and the rest fall at `max − theirs` ticks later. Called after
   * every Join Battle roll so late-arriving rolls adjust the standings.
   */
  async _recomputeTicks() {
    const entries = [];
    for (const c of this.combatants) {
      const s = c.getFlag("exalted2e", "joinBattleSuccesses");
      if (typeof s !== "number") continue;
      const botched = !!c.getFlag("exalted2e", "joinBattleBotched");
      entries.push({ id: c.id, successes: s, botched });
    }
    if (entries.length === 0) return;

    // Canonical wheel cap: botchers land on tick 6 regardless of the math;
    // everyone else lands at max-theirs, clamped to 6.
    const max = Math.max(...entries.map(e => e.successes));
    const updates = entries.map(({ id, successes, botched }) => ({
      _id:        id,
      initiative: computeTickFromJB(successes, botched, max)
    }));
    await this.updateEmbeddedDocuments("Combatant", updates);
  }

  /** Roll Join Battle for every combatant in this combat. */
  async rollJoinBattle() {
    const ids = this.combatants.map(c => c.id);
    return this.rollInitiative(ids);
  }

  /** Roll Join Battle only for combatants whose actor isn't player-owned. */
  async rollJoinBattleForNPCs() {
    const ids = this.combatants
      .filter(c => c.actor && !c.actor.hasPlayerOwner)
      .map(c => c.id);
    if (ids.length === 0) {
      ui.notifications.info(game.i18n.localize("EX2E.NoNPCsToRoll"));
      return this;
    }
    return this.rollInitiative(ids);
  }

  /**
   * Commit the current combatant's action into the wheel: push their
   * initiative to `currentTick + speed`, mark them as acted-this-tick, and
   * clear any declaration flags (flurry / pendingAction) tied to the
   * finished action. Does NOT advance the wheel — that's the GM's job via
   * `advanceWheel()`.
   *
   * Speed 0 keeps the combatant at the current tick so the next
   * `advanceWheel()` frees them again (how Move / 0-speed actions earn a
   * turn every tick).
   */
  async advanceCurrentByTicks(speed) {
    const current = this.combatant;
    if (!current) return;
    const safeSpeed = Math.max(0, Math.floor(Number(speed) || 0));

    // Totemic fade: drop to Bonfire if no peripheral was spent this action.
    if (current.actor) {
      const sp      = current.actor.system.scenePeripheral ?? 0;
      const startSp = current.getFlag("exalted2e", "peripheralAtActionStart") ?? sp;
      if (sp >= EX2E.ANIMA_THRESHOLDS.totemic && sp <= startSp) {
        await current.actor.update(
          { "system.scenePeripheral": EX2E.ANIMA_THRESHOLDS.totemic - 1 },
          { scenePeripheralBefore: sp }
        );
      }
    }

    // Sticky DV AEs (Aim, Guard, etc.) survive the prior abortable
    // action's own refresh but must clear at the end of whatever we
    // commit NEXT. Flip them to non-sticky here so the upcoming
    // `advanceWheel` refresh tears them down alongside the new action's
    // DV AE. Runs before the flurry/pending snapshots so we don't touch
    // the freshly-stamped abortable DV AE for THIS action.
    if (current.actor) {
      const stickies = current.actor.effects.filter(e =>
        e.flags?.exalted2e?.dvSticky === true
        && e.flags?.exalted2e?.dvRefreshable === true
      );
      for (const ae of stickies) {
        // Only flip AEs stamped by a PRIOR commit. The DV AE created as
        // part of the current declaration (the one whose id matches the
        // pendingAction we're about to snapshot) stays sticky — it's
        // the new abortable action's own penalty.
        const currentDvId = current.getFlag("exalted2e", "pendingAction")?.dvEffectId;
        if (ae.id === currentDvId) continue;
        await ae.update({ "flags.exalted2e.dvSticky": false });
      }
    }

    // Snapshot the action that's being committed so the Abort button has
    // something to read after the pendingAction / flurry declaration is
    // cleared. Flurries aren't abortable; single actions inherit their
    // `abortable` flag from EX2E.actions.
    const pending = current.getFlag("exalted2e", "pendingAction") ?? null;
    const flurry  = current.getFlag("exalted2e", "flurry")        ?? null;

    // If this combatant is a clinch controller but the declared flurry
    // contains no clinch action, release the clinch before advancing.
    const clinchFlag = current.flags?.exalted2e?.clinch ?? null;
    if (clinchFlag?.role === "controller" && flurry) {
      const CLINCH_KEYS = new Set(["clinchHold", "clinchCrush", "clinchThrow"]);
      const hasClinchAction = (flurry.actions ?? []).some(a => CLINCH_KEYS.has(a.actionKey ?? a));
      if (!hasClinchAction) {
        const { releaseClinch } = await import("../rolls/clinch.mjs");
        const heldCombatant = this.combatants.get(clinchFlag.heldCombatantId);
        await releaseClinch(current, heldCombatant);
      }
    }

    let committedAction = null;
    if (pending) {
      committedAction = {
        actionKey:   pending.actionKey ?? null,
        label:       pending.label     ?? "",
        speed:       safeSpeed,
        dvPenalty:   pending.dvPenalty ?? 0,
        dvEffectId:  pending.dvEffectId ?? null,
        abortable:   !!pending.abortable,
        aborted:     false
      };
    } else if (flurry) {
      committedAction = {
        actionKey: "flurry",
        label:     game.i18n.localize("EX2E.FlurryDeclared"),
        speed:     safeSpeed,
        dvPenalty: flurry.dvPenalty ?? 0,
        abortable: false,
        aborted:   false
      };
    }

    const updates = {
      initiative: this.currentTick + safeSpeed,
      "flags.exalted2e.actedThisTick": true
    };
    if (committedAction) {
      updates["flags.exalted2e.committedAction"] = committedAction;
    } else if (current.getFlag("exalted2e", "committedAction")) {
      updates["flags.exalted2e.-=committedAction"] = null;
    }
    if (current.getFlag("exalted2e", "flurry")) {
      updates["flags.exalted2e.-=flurry"] = null;
    }
    if (current.getFlag("exalted2e", "pendingAction")) {
      updates["flags.exalted2e.-=pendingAction"] = null;
    }

    // ── Multi-tick action commit dispatch ───────────────────────────────
    // Reads the active multi-tick action (single slot) and asks its
    // handler what to do — clear, apply abort penalty, or both. Aim's
    // handler covers the prior planCommitOnAim semantics; future
    // consumers (sorcery, clinch, warstrider) plug in via the registry.
    const { plan: mtPlan } = await planCommitOther(current, pending, flurry);
    if (mtPlan.clearAction) {
      updates["flags.exalted2e.-=multiTickAction"] = null;
    }
    if (mtPlan.applyAbortPenalty && current.actor) {
      await current.actor.applyInternalPenalty(2, {
        type:  "all",
        label: game.i18n.localize("EX2E.AimAbortedPenaltyLabel"),
        icon:  "icons/svg/ruins.svg"
      });
    }

    await current.update(updates);
    // `turn = 0` rehydrates `combat.combatant` to whoever is first in the
    // freshly-sorted list (next free-and-unacted combatant).
    await this.update({ turn: 0 });

    // Auto-advance held clinch participants — they never take turns while held.
    // If the new current combatant is held, push them one tick behind the
    // controller and re-sort so the controller (or next free combatant) acts.
    const heldNext = this.combatant;
    const heldNextClinch = heldNext?.flags?.exalted2e?.clinch;
    if (heldNextClinch?.role === "held") {
      const controller = this.combatants.get(heldNextClinch.controllerCombatantId);
      if (controller) {
        await heldNext.update({ initiative: controller.initiative + 1 });
        await this.update({ turn: 0 });
      }
    }

    // Clear expired coordination AEs (tick-based, not refreshable-based).
    // Strict `<` so combatants on the SAME tick as the expiry still benefit.
    const newTick = this.combatant?.initiative ?? 0;
    const toDeleteCoord = [];
    for (const a of game.actors) {
      for (const ae of a.effects) {
        const expiry = ae.flags?.exalted2e?.coordinationExpiry;
        if (expiry && expiry.tick < newTick) toDeleteCoord.push({ actor: a, aeId: ae.id });
      }
    }
    for (const { actor: a, aeId } of toDeleteCoord) {
      await a.deleteEmbeddedDocuments("ActiveEffect", [aeId]);
    }

    // Stamp incoming combatant's peripheral so the next Totemic check can tell
    // whether peripheral was spent during this coming action.
    const next = this.combatant;
    if (next?.actor?.type === "character") {
      await next.update({
        "flags.exalted2e.peripheralAtActionStart": next.actor.system.scenePeripheral ?? 0
      });
    }
  }

  /**
   * Advance the wheel by one tick (GM-only). Clears every combatant's
   * acted-this-tick flag and refreshes DV penalties on any combatant who
   * lands on the new tick (they just finished their Speed-N action and
   * their DV penalty window closes as their next action begins).
   */
  async advanceWheel() {
    if (!ex2eCan("combatFlow")) return;
    const oldTick = this.currentTick;
    const newTick = oldTick + 1;

    // House rule: any free-but-unacted combatant at wheel-advance time is
    // treated as having taken a 1-tick pass action. Bumps their initiative
    // to `oldTick + 1` so they stay aligned with the wheel instead of
    // falling behind. Move-only characters (who committed Move this tick)
    // have actedThisTick set, so they're skipped.
    const passUpdates = [];
    for (const c of this.combatants) {
      if (c.getFlag("exalted2e", "actedThisTick")) continue;
      const init = Number.isFinite(c.initiative) ? c.initiative : 0;
      if (init > oldTick) continue;
      passUpdates.push({ _id: c.id, initiative: oldTick + 1 });
    }
    if (passUpdates.length > 0) {
      await this.updateEmbeddedDocuments("Combatant", passUpdates);
    }

    await this.setFlag("exalted2e", "currentTick", newTick);

    // Snapshot who acted this tick BEFORE clearing the flag — used below
    // to gate DV refresh / stunt payout to only the combatants whose
    // committed action is landing on the new tick (or who took an
    // explicit Finish-Turn this tick). Without this, a pass-action-bumped
    // combatant whose initiative was just bumped to newTick would also
    // get their DVs refreshed, even though they never declared anything.
    const actedThisTickIds = new Set();
    const clears = [];
    for (const c of this.combatants) {
      if (c.getFlag("exalted2e", "actedThisTick")) {
        actedThisTickIds.add(c.id);
        clears.push({ _id: c.id, "flags.exalted2e.-=actedThisTick": null });
      }
    }
    if (clears.length > 0) {
      await this.updateEmbeddedDocuments("Combatant", clears);
    }

    // Multi-tick action dispatch: bump ticksElapsed (and cycleCount on
    // boundary), persist, then fire onComplete (boundary only) and
    // onTick (every tick) per active multi-tick action. Sequential per
    // combatant — handlers may write to flags / actor state / chat.
    for (const c of this.combatants) {
      if (c.getFlag("exalted2e", "multiTickAction")) {
        await dispatchTickAdvance(c, this);
      }
    }

    // Refresh DVs + drain banked stunt rewards + clear committedAction
    // for anyone whose committed action lands exactly on the new tick —
    // they're transitioning from mid-action to free. A combatant counts
    // as "landing" only if they have a committedAction snapshot from a
    // prior commit (long-speed action resolving on a later tick) OR
    // they actedThisTick (explicit Finish-Turn this round). Pure
    // pass-action bumps don't count — those combatants never declared
    // anything, so their DVs shouldn't refresh.
    for (const c of this.combatants) {
      if (c.initiative !== newTick) continue;
      const landed = !!c.getFlag("exalted2e", "committedAction")
        || actedThisTickIds.has(c.id);
      if (!landed) continue;
      if (c.actor) {
        // Pay the pending stunt reward first: the DV refresh deletes its effect.
        await payPendingStuntRewards(c);
        await this._refreshDVsFor(c.actor);
        await decrementActionCharmsFor(c.actor);
      }
      if (c.getFlag("exalted2e", "committedAction")) {
        await c.unsetFlag("exalted2e", "committedAction");
      }
    }

    await this.update({ turn: 0 });
  }

  /**
   * Delete every dvRefreshable ActiveEffect on the given actor, except
   * those flagged as sticky (Aim / Guard etc.). Sticky AEs survive this
   * refresh — they're flipped to non-sticky at the combatant's NEXT
   * commit, so they clear on the action-after-the-abortable one.
   */
  async _refreshDVsFor(actor) {
    const toDelete = actor.effects
      .filter(e => e.flags?.exalted2e?.dvRefreshable === true
                && e.flags?.exalted2e?.dvSticky      !== true)
      .map(e => e.id);
    if (toDelete.length > 0) {
      await actor.deleteEmbeddedDocuments("ActiveEffect", toDelete);
    }
  }

  /**
   * Combat start seats the wheel at tick 0. The JB-0 combatant(s) are
   * immediately free; the rest wait for Next Tick. Also clears any stale
   * acted flags from a previous encounter on the same actors.
   */
  async startCombat() {
    const result = await super.startCombat();
    await this.setFlag("exalted2e", "currentTick", 0);
    const clears = [];
    for (const c of this.combatants) {
      if (c.getFlag("exalted2e", "actedThisTick")) {
        clears.push({ _id: c.id, "flags.exalted2e.-=actedThisTick": null });
      }
    }
    if (clears.length > 0) {
      await this.updateEmbeddedDocuments("Combatant", clears);
    }
    // Tick-0 combatants start with a clean DV slate.
    for (const c of this.combatants) {
      if (c.initiative === 0 && c.actor) {
        await this._refreshDVsFor(c.actor);
      }
    }
    // Stamp the first active combatant so the Totemic check has a baseline.
    // In multi-combatant combat this stamps whoever sorts first before JB
    // rolls. After JB, advanceCurrentByTicks will stamp subsequent actors.
    const first = this.combatant;
    if (first?.actor?.type === "character") {
      await first.update({
        "flags.exalted2e.peripheralAtActionStart": first.actor.system.scenePeripheral ?? 0
      });
    }
    return result;
  }

  /**
   * Override to clear per-scene social-attack state when combat ends.
   * Mirrors the End Scene button on the JoinBattlePanel — both routes
   * call `clearSocialScene` to wipe natural-drain counters and
   * unnatural-Limit-granted flags from every actor.
   */
  async endCombat() {
    const { clearSocialScene } = await import("../ui/social-scene.mjs");
    const { clearAllMultiTickActions } = await import("../combat/multi-tick.mjs");
    // Drain killing-blow stunt rewards before combatants are torn down.
    // A 3-die stunt that ends combat (e.g., the deciding attack) would
    // otherwise lose its DV-refresh window and silently vanish.
    for (const c of this.combatants) {
      if (c.actor) await payPendingStuntRewards(c);
    }
    await clearSocialScene({ silent: true });
    await clearAllMultiTickActions(this);
    const characterCombatants = [...this.combatants].filter(c => c.actor?.type === "character");
    await Promise.all(
      characterCombatants.map(c => {
        const oldSp = c.actor.system.scenePeripheral ?? 0;
        const newSp = sceneChangeFade(oldSp);
        return c.actor.update(
          { "system.scenePeripheral": newSp },
          { scenePeripheralBefore: oldSp }
        );
      })
    );
    // Dissipate Overdrive mote pool at scene end
    await Promise.all(
      characterCombatants
        .filter(c => (c.actor.system.motes?.peripheral?.overdrive ?? 0) > 0)
        .map(c => c.actor.update({ "system.motes.peripheral.overdrive": 0 }))
    );

    // Expire Attunement motes (Surging Essence Reactor) at scene end.
    // Newly-attuned-via-attunement artifacts become unattuned; replaced-commitment
    // artifacts revert to real-mote funding (peripheral may not cover them — Solar
    // can un-attune manually if needed).
    for (const c of characterCombatants) {
      const actor = c.actor;
      if ((actor.system.attunementMotes ?? 0) === 0 &&
          !actor.items.some(i => (i.system.attunementMotesCover ?? 0) > 0)) continue;

      const coverItems = actor.items.filter(i => (i.system.attunementMotesCover ?? 0) > 0);
      for (const item of coverItems) {
        if (item.system.attunedViaAttunement) {
          await item.update({ "system.attuned": false, "system.attunementMotesCover": 0, "system.attunedViaAttunement": false });
        } else {
          await item.update({ "system.attunementMotesCover": 0, "system.attunedViaAttunement": false });
        }
      }
      await actor.update({ "system.attunementMotes": 0 });
    }

    return super.endCombat();
  }

  /** Wits + Awareness for characters / combat.joinBattle for NPCs. */
  _joinBattlePoolFor(actor) {
    const s = actor.system ?? {};
    if (actor.type === "character") {
      return (s.attributes?.wits?.value ?? 0) + (s.abilities?.awareness?.value ?? 0);
    }
    if (actor.type === "npc") {
      return s.combat?.joinBattle ?? 0;
    }
    return 0;
  }
}
