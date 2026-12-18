/**
 * combat-flow.mjs – Combat lifecycle / cleanup hooks.
 *
 * Registered at top-level from the entry point via registerCombatFlowHooks().
 * Covers: flux-damage ticks, multi-tick cleanup, clinch cleanup, social-scene
 * cleanup, and unit-combatant initialisation on createCombatant.
 */

import { EX2E }          from "../config.mjs";
import { _applyFluxDamage } from "./actor-lifecycle.mjs";
import { ex2ePick } from "../apps/ex2e-dialog.mjs";
import { COMBAT_TYPES, COMBAT_TYPE_META, normalizeCombatType, canAddCombatant } from "../helpers/combat-type.mjs";

/**
 * Run when a combat's type is set or changed (GM only).
 *  - Mass: units stay; they roll Join War from the Encounter panel.
 *  - Anything else: units are removed, and the GM is told.
 */
async function _applyCombatTypeToUnits(combat) {
  const type  = normalizeCombatType(combat.getFlag("exalted2e", "combatType"));
  const units = combat.combatants.filter(c => c.actor?.type === "unit");
  if (units.length === 0) return;
  if (type === "mass") return;   // units roll Join War from the Encounter panel
  for (const c of units) {
    ui.notifications.warn(game.i18n.format("EX2E.CombatUnitBlocked", { name: c.actor?.name ?? "" }));
  }
  await combat.deleteEmbeddedDocuments("Combatant", units.map(c => c.id));
}

export function registerCombatFlowHooks() {

  // ── Encounter type: the creating GM picks Physical / Social / Mass ───────────
  Hooks.on("createCombat", async (combat, _options, userId) => {
    if (game.user.id !== userId || !game.user.isGM) return;
    if (combat.getFlag("exalted2e", "combatType")) return;
    // The Quench test world creates combats from code: skip the dialog and allow
    // every combatant kind (mass accepts heroes and units).
    if (game.world?.id === "exalted2e-test") {
      await combat.setFlag("exalted2e", "combatType", "mass");
      return;
    }
    const picked = await ex2ePick({
      title: game.i18n.localize("EX2E.CombatTypeTitle"),
      choices: COMBAT_TYPES.map(id => ({
        id, label: game.i18n.localize(COMBAT_TYPE_META[id].labelKey), icon: `fa-solid ${COMBAT_TYPE_META[id].icon}`
      }))
    });
    await combat.setFlag("exalted2e", "combatType", normalizeCombatType(picked));
  });

  // ── Encounter type selector in the tracker header (GM changes it, others see it) ──
  Hooks.on("renderCombatTracker", (app, html) => {
    const el = html instanceof HTMLElement ? html : (html?.[0] ?? html);
    const combat = app.viewed;
    if (!el?.querySelector || !combat) return;
    const host = el.querySelector(".combat-tracker-header") ?? el.querySelector("header");
    if (!host || host.querySelector(".ex2e-combat-type")) return;
    const type = normalizeCombatType(combat.getFlag("exalted2e", "combatType"));
    const wrap = document.createElement("label");
    wrap.className = "ex2e-combat-type";
    wrap.dataset.tooltip = game.i18n.localize("EX2E.CombatTypeTitle");
    const icon = document.createElement("i");
    icon.className = `fa-solid ${COMBAT_TYPE_META[type].icon}`;
    wrap.append(icon);
    if (game.user.isGM) {
      const sel = document.createElement("select");
      for (const id of COMBAT_TYPES) {
        const opt = document.createElement("option");
        opt.value = id;
        opt.textContent = game.i18n.localize(COMBAT_TYPE_META[id].labelKey);
        opt.selected = id === type;
        sel.append(opt);
      }
      sel.addEventListener("change", () => combat.setFlag("exalted2e", "combatType", sel.value));
      wrap.append(sel);
    } else {
      const span = document.createElement("span");
      span.textContent = game.i18n.localize(COMBAT_TYPE_META[type].labelKey);
      wrap.append(span);
    }
    host.append(wrap);
  });

  // ── Units belong in mass combat only ─────────────────────────────────────────
  Hooks.on("preCreateCombatant", (combatant) => {
    const combat = combatant.parent;
    if (!combat) return;
    const type = combat.getFlag("exalted2e", "combatType");
    // No type yet (the picker is still open): accept the combatant. Units are
    // removed afterwards if the GM picks a type that does not allow them.
    if (!type) return;
    if (canAddCombatant(type, combatant.actor?.type)) return;
    if (game.user.isGM) {
      ui.notifications.warn(game.i18n.format("EX2E.CombatUnitBlocked", { name: combatant.actor?.name ?? "" }));
    }
    return false;
  });

  Hooks.on("updateCombat", async (combat, changes, _options, userId) => {
    if (game.user.id !== userId) return;
    if (changes?.flags?.exalted2e?.combatType !== undefined && game.user.isGM) {
      await _applyCombatTypeToUnits(combat);
    }
    const newTick = changes?.flags?.exalted2e?.currentTick;
    if (newTick == null) return;

    for (const combatant of combat.combatants) {
      const nextFireTick = combatant.flags?.exalted2e?.fluxNextFireTick;
      if (nextFireTick == null) continue;
      if (newTick < nextFireTick) continue;

      const actor = combatant.actor;
      if (!actor) continue;
      const tier = actor.system.anima;
      if (!EX2E.DB_FLUX[tier]) continue;

      await _applyFluxDamage(actor, tier);
      const interval = EX2E.DB_FLUX[tier].interval;
      await combatant.setFlag("exalted2e", "fluxNextFireTick", newTick + interval);
    }
  });

  // Clear multi-tick action flags whenever a combat is deleted (covers the
  // "End Encounter" → delete path as well as out-of-band deletions).
  Hooks.on("deleteCombat", async (combat) => {
    if (!combat?.combatants) return;
    const { clearAllMultiTickActions, pendingClears } = await import("../combat/multi-tick.mjs");
    // skipFlagUpdate: combatants are embedded in the combat being deleted,
    // so updating their flags would fail with "does not exist in combats".
    // The run is tracked so a caller can wait for it (see settlePendingClears).
    const run = clearAllMultiTickActions(combat, { skipFlagUpdate: true });
    pendingClears.add(run);
    try { await run; } finally { pendingClears.delete(run); }
  });

  // Clear active clinch flags when combat ends to prevent held actors from
  // remaining in a held state after combat concludes.
  Hooks.on("deleteCombat", async (combat) => {
    if (!combat?.combatants) return;
    const [{ releaseClinch }, { pendingClears }] = await Promise.all([
      import("../rolls/clinch.mjs"),
      import("../combat/multi-tick.mjs"),
    ]);
    const controllers = combat.combatants.filter(
      c => c.flags?.exalted2e?.clinch?.role === "controller"
    );
    // The combat is already deleted: releaseClinch skips the combatant writes
    // and only lifts the restrain status. The run is tracked so a caller can
    // wait for it (see settlePendingClears).
    const run = (async () => {
      for (const controller of controllers) {
        const heldId        = controller.flags.exalted2e.clinch.heldCombatantId;
        const heldCombatant = combat.combatants.get(heldId);
        await releaseClinch(controller, heldCombatant);
      }
    })();
    pendingClears.add(run);
    try { await run; } finally { pendingClears.delete(run); }
  });
  // mountedOn is stored on the actor flag and persists until explicitly dismounted.

  Hooks.on("deleteCombatant", async (combatant) => {
    const clinchFlag = combatant.flags?.exalted2e?.clinch;
    if (!clinchFlag) return;
    const combat = game.combats?.get(combatant.combatId);
    if (!combat?.combatants) return;
    const { releaseClinch } = await import("../rolls/clinch.mjs");
    if (clinchFlag.role === "controller") {
      const heldCombatant = combat.combatants.get(clinchFlag.heldCombatantId);
      await releaseClinch(combatant, heldCombatant);
    } else if (clinchFlag.role === "held") {
      const controllerCombatant = combat.combatants.get(clinchFlag.controllerCombatantId);
      await releaseClinch(controllerCombatant, combatant);
    }
  });

  // ── Auto-clear social-scene state on combat deletion ──────────────────────
  // `endCombat()` (overridden in ExaltedCombat) handles the normal "End
  // Combat" button flow. This hook covers the parallel path where a GM
  // deletes the combat document directly — both routes funnel through
  // the same `clearSocialScene` helper.
  Hooks.on("deleteCombat", async () => {
    const { clearSocialScene, clearIntimacyAblation } = await import("../ui/social-scene.mjs");
    await clearSocialScene({ silent: true });
    const { clearActorForms } = await import("../combat/form-charms.mjs");
    const { clearSceneCharms } = await import("../helpers/charm-deactivation.mjs");
    const sceneActors = canvas.scene?.tokens?.contents?.map(t => t.actor).filter(Boolean) ?? [];
    for (const actor of sceneActors) {
      await clearActorForms(actor);
      await clearSceneCharms(actor);
      await clearIntimacyAblation(actor);
    }
  });

  // ── Unit: record starting Magnitude when a unit joins combat ─────────────────
  Hooks.on("createCombatant", async (combatant) => {
    const actor = combatant.actor;
    if (actor?.type !== "unit") return;
    await combatant.setFlag("exalted2e", "magnitudeAtJoinWar", actor.system.magnitude.value);
  });

}
