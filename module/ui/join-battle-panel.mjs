import { ensureCombatHUDLeftColumn } from "./action-quickbar.mjs";
import { ex2eCan } from "../helpers/permissions.mjs";
import { COMBAT_TYPES, COMBAT_TYPE_META, normalizeCombatType, joinRollLabelKey } from "../helpers/combat-type.mjs";

/**
 * JoinBattlePanel — phase-1 HUD that surfaces Join Battle controls right
 * above the tick wheel so the GM (and players) don't have to visit the
 * combat tracker tab just to kick off initiative.
 *
 * Shown only when a combat exists, isn't started yet, and at least one
 * combatant still needs a JB roll. Renders:
 *   • Roll Join Battle          (current user's unrolled combatants)
 *   • Roll All / Roll NPCs      (GM only)
 *
 * Always renders the End Scene button to any user with combatFlow
 * permission, regardless of combat state.
 */
export class JoinBattlePanel {
  static _instance = null;

  static get instance() {
    if (!this._instance) this._instance = new JoinBattlePanel();
    return this._instance;
  }

  constructor() {
    this._root = null;
    this._build();
  }

  _build() {
    const col = ensureCombatHUDLeftColumn();
    const root = document.createElement("div");
    root.id = "ex2e-jb-panel";
    root.classList.add("ex2e-jb-panel", "hidden");
    // Stack above the wheel.
    col.insertBefore(root, col.firstChild);
    this._root = root;
  }

  refresh() {
    const combat = game.combat
      ?? (game.combats?.contents ?? []).find(c => c.scene?.id === canvas.scene?.id)
      ?? null;
    const canDriveCombat = ex2eCan("combatFlow");

    // Determine which (if any) JB-phase section to render above End Scene.
    let topSection = null;  // "rolls" | "begin" | null

    if (combat && !combat.started) {
      const combatants = combat.combatants.contents ?? [...combat.combatants];
      if (combatants.length > 0) {
        const unrolled = combatants.filter(c =>
          typeof c.flags?.exalted2e?.joinBattleSuccesses !== "number"
        );
        if (unrolled.length === 0) {
          if (canDriveCombat) topSection = "begin";
        } else {
          const myUnrolled = unrolled.filter(c =>
            !!c.actor?.testUserPermission(game.user, "OWNER")
          );
          if (canDriveCombat || myUnrolled.length > 0) topSection = "rolls";
        }
      }
    }

    // End Scene visibility — always shown to combat-flow-capable users.
    // The Battle Wheel has its own End Scene button, so hide this one while it shows.
    const wheelOn = !!combat?.started && (combat.combatants?.size ?? combat.combatants?.contents?.length ?? 0) > 0;
    const showEndScene = canDriveCombat && !wheelOn;

    // The encounter type is chosen here, before any initiative roll.
    const showType = !!combat && !combat.started && canDriveCombat;

    if (!topSection && !showEndScene && !showType) {
      this._hide();
      return;
    }

    this._render({ combat, canDriveCombat, topSection, showEndScene, showType });
    this._show();
  }

  _render({ combat, canDriveCombat, topSection, showEndScene, showType }) {
    const parts = [];

    if (showType) {
      const type = normalizeCombatType(combat.getFlag?.("exalted2e", "combatType"));
      const loc  = (k) => game.i18n.localize(k);
      parts.push(`<div class="jb-title">${loc("EX2E.CombatTypeTitle")}</div>`);
      if (canDriveCombat) {
        parts.push(`<div class="jb-row jb-type-row">${COMBAT_TYPES.map(id =>
          `<button type="button" class="jb-btn jb-type${id === type ? " active" : ""}" data-type="${id}" title="${loc(COMBAT_TYPE_META[id].labelKey)}">
             <i class="fa-solid ${COMBAT_TYPE_META[id].icon}"></i><span class="jb-label"> ${loc(COMBAT_TYPE_META[id].labelKey)}</span>
           </button>`).join("")}</div>`);
      } else {
        parts.push(`<div class="jb-type-label"><i class="fa-solid ${COMBAT_TYPE_META[type].icon}"></i> ${loc(COMBAT_TYPE_META[type].labelKey)}</div>`);
      }
    }

    if (topSection === "rolls") {
      parts.push(`<div class="jb-title">${game.i18n.localize(joinRollLabelKey(combat.getFlag?.("exalted2e", "combatType")))}</div>`);
      if (canDriveCombat) {
        parts.push(
          `<div class="jb-row">
             <button type="button" class="jb-btn jb-roll-all" title="${game.i18n.localize("EX2E.RollJoinBattle")}">
               <i class="fa-solid fa-dice-d10"></i><span class="jb-label"> ${game.i18n.localize("EX2E.RollJoinBattle")}</span>
             </button>
             <button type="button" class="jb-btn jb-roll-npcs" title="${game.i18n.localize("EX2E.RollJoinBattleNPC")}">
               <i class="fa-solid fa-skull"></i><span class="jb-label"> ${game.i18n.localize("EX2E.RollJoinBattleNPC")}</span>
             </button>
           </div>`
        );
      } else {
        parts.push(
          `<button type="button" class="jb-btn jb-roll-mine" title="${game.i18n.localize("EX2E.RollJoinBattle")}">
             <i class="fa-solid fa-dice-d10"></i><span class="jb-label"> ${game.i18n.localize("EX2E.RollJoinBattle")}</span>
           </button>`
        );
      }
    } else if (topSection === "begin") {
      parts.push(`<div class="jb-title">${game.i18n.localize("EX2E.JoinBattle")}</div>`);
      parts.push(
        `<button type="button" class="jb-btn jb-begin" title="${game.i18n.localize("EX2E.BeginEncounterTooltip")}">
           <i class="fa-solid fa-flag"></i> ${game.i18n.localize("EX2E.BeginEncounter")}
         </button>`
      );
    }

    if (showType) {
      parts.push(
        `<div class="jb-row jb-cancel-row">
           <button type="button" class="jb-btn jb-cancel" title="${game.i18n.localize("EX2E.CancelEncounterTooltip")}">
             <i class="fa-solid fa-ban"></i> ${game.i18n.localize("EX2E.CancelEncounter")}
           </button>
         </div>`
      );
    }

    if (showEndScene) {
      parts.push(
        `<div class="jb-row jb-end-scene-row">
           <button type="button" class="jb-btn jb-end-scene" title="${game.i18n.localize("EX2E.EndScene")}">
             <i class="fa-solid fa-flag-checkered"></i> ${game.i18n.localize("EX2E.EndScene")}
           </button>
         </div>`
      );
    }

    this._root.innerHTML = parts.join("");

    // Wire click handlers based on which sections rendered.
    this._root.querySelectorAll(".jb-type").forEach(btn =>
      btn.addEventListener("click", () => combat?.setFlag("exalted2e", "combatType", btn.dataset.type)));
    this._root.querySelector(".jb-roll-mine")?.addEventListener("click", async () => {
      if (!combat) return;
      const combatants = combat.combatants.contents ?? [...combat.combatants];
      const myUnrolled = combatants.filter(c =>
        typeof c.flags?.exalted2e?.joinBattleSuccesses !== "number" &&
        !!c.actor?.testUserPermission(game.user, "OWNER")
      );
      const ids = myUnrolled.map(c => c.id);
      if (ids.length > 0) await combat.rollInitiative(ids);
    });
    this._root.querySelector(".jb-roll-all")?.addEventListener("click", async () => {
      if (combat) await combat.rollJoinBattle();
    });
    this._root.querySelector(".jb-roll-npcs")?.addEventListener("click", async () => {
      if (combat) await combat.rollJoinBattleForNPCs();
    });
    this._root.querySelector(".jb-cancel")?.addEventListener("click", async () => {
      if (!combat) return;
      const { ex2eConfirm } = await import("../apps/ex2e-dialog.mjs");
      const ok = await ex2eConfirm({
        title: game.i18n.localize("EX2E.CancelEncounter"),
        body:  `<p>${game.i18n.localize("EX2E.CancelEncounterConfirm")}</p>`,
        yes:   game.i18n.localize("EX2E.CancelEncounter"),
        danger: true,
      });
      // Deleting the combat runs the normal end-of-combat cleanup hooks.
      if (ok) await combat.delete();
    });
    this._root.querySelector(".jb-begin")?.addEventListener("click", async () => {
      if (combat) await combat.startCombat();
    });
    this._root.querySelector(".jb-end-scene")?.addEventListener("click", async () => {
      const { clearSocialScene, clearIntimacyAblation } = await import("./social-scene.mjs");
      await clearSocialScene();
      const { clearActorForms } = await import("../combat/form-charms.mjs");
      const { stepDownAnima }   = await import("../combat/anima-math.mjs");
      const sceneActors = canvas.scene?.tokens?.contents?.map(t => t.actor).filter(Boolean) ?? [];
      for (const actor of sceneActors) {
        await clearActorForms(actor);
        await clearIntimacyAblation(actor);
        await stepDownAnima(actor);
      }
    });
  }

  _show() { this._root.classList.remove("hidden"); }
  _hide() { this._root.classList.add("hidden"); }
}
