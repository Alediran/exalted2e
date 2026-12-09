import { ExaltedRoll } from "./exalted-roll.mjs";
import { clinchOutcome, clinchDamageDice, clinchFreezeInitiative } from "./clinch-math.mjs";
import { isActorLive, isCombatantLive } from "../helpers/doc-liveness.mjs";
import { presentOrLegacy, liveAudience, liveFormat } from "../live/gate.mjs";
import { clinchControlFields } from "../live/builders.mjs";

// ── Async Foundry functions ───────────────────────────────────────────

/**
 * Roll control pools (Str + MA) for both parties, post the result, and return the outcome.
 * The result is a chat card, or a toast and session log entry when `ephemeral` is true
 * (the caller passes true when the attack that caused it runs as an ephemeral flow).
 * @param {{ ephemeral?: boolean }} [options]
 */
export async function rollClinchControl(attackerActor, targetActor, { ephemeral = false } = {}) {
  const aStr = attackerActor.system.attributes?.strength?.value  ?? 0;
  const aMA  = attackerActor.system.abilities?.martialArts?.value ?? 0;
  const dStr = targetActor.system.attributes?.strength?.value    ?? 0;
  const dMA  = targetActor.system.abilities?.martialArts?.value  ?? 0;

  const [aResult, dResult] = await Promise.all([
    ExaltedRoll.rollPool(attackerActor, {
      pool:     aStr + aMA,
      flavor:   game.i18n.localize("EX2E.ClinchControlRoll"),
      category: "physical"
    }),
    ExaltedRoll.rollPool(targetActor, {
      pool:     dStr + dMA,
      flavor:   game.i18n.localize("EX2E.ClinchControlRoll"),
      category: "physical"
    }),
  ]);

  const outcome = clinchOutcome(aResult.successes, dResult.successes);

  const view = {
    established:       outcome.attackerWins,
    controllerName:    attackerActor.name,
    heldName:          targetActor.name,
    attackerSuccesses: aResult.successes,
    defenderSuccesses: dResult.successes,
    controlMargin:     outcome.controlMargin,
  };
  const postCard = async () => {
    const content = await foundry.applications.handlebars.renderTemplate(
      "systems/exalted2e/templates/chat/clinch-established.hbs", view);
    return ChatMessage.create({ content, speaker: ChatMessage.getSpeaker({ actor: attackerActor }) });
  };
  if (ephemeral) {
    // The dice already went out through rollPool. presentOrLegacy posts the card if the engine is off or the emit fails.
    await presentOrLegacy(
      () => clinchControlFields(view, { audience: liveAudience([attackerActor, targetActor]), t: liveFormat }),
      postCard);
  } else {
    await postCard();
  }

  return {
    attackerSuccesses: aResult.successes,
    defenderSuccesses: dResult.successes,
    controlMargin:     outcome.controlMargin,
    attackerWins:      outcome.attackerWins,
  };
}

/**
 * Stamp clinch flags on both combatants and freeze the held combatant's
 * initiative so they do not become active before the controller's first
 * sub-action.
 */
export async function stampClinchState(combat, controllerCombatant, heldCombatant, controlMargin) {
  await Promise.all([
    controllerCombatant.setFlag("exalted2e", "clinch", {
      role:             "controller",
      heldCombatantId:  heldCombatant.id,
      controlMargin,
    }),
    heldCombatant.setFlag("exalted2e", "clinch", {
      role:                  "held",
      controllerCombatantId: controllerCombatant.id,
    }),
  ]);
  const frozenTick = clinchFreezeInitiative(controllerCombatant.initiative ?? 0, 3);
  await heldCombatant.update({ initiative: frozenTick });
  await heldCombatant.actor?.toggleStatusEffect("restrain", { active: true });
}

/**
 * Execute a clinch sub-action (hold, crush, throw, release).
 * Caller is responsible for calling combat.advanceCurrentByTicks(speed) afterwards.
 */
export async function applyClinchSubAction(combat, controllerCombatant, subAction) {
  const controllerActor = controllerCombatant.actor;
  const clinchFlag      = controllerCombatant.flags?.exalted2e?.clinch;
  if (!clinchFlag || clinchFlag.role !== "controller") return;

  const heldCombatant = combat.combatants.get(clinchFlag.heldCombatantId);
  const heldActor     = heldCombatant?.actor;
  if (!heldActor) return;

  const str    = controllerActor.system.attributes?.strength?.value ?? 0;
  const damage = clinchDamageDice(str);

  switch (subAction) {
    case "hold": {
      const content = await foundry.applications.handlebars.renderTemplate(
        "systems/exalted2e/templates/chat/clinch-action.hbs",
        { subAction: "hold", controllerName: controllerActor.name, heldName: heldActor.name }
      );
      await ChatMessage.create({ content, speaker: ChatMessage.getSpeaker({ actor: controllerActor }) });
      // +4 (speed 3 + 1) so held lands one tick *behind* where the controller
      // will be after advanceCurrentByTicks(3), preventing a tick tie.
      const frozenTick = clinchFreezeInitiative(controllerCombatant.initiative ?? 0, 4);
      await heldCombatant.update({ initiative: frozenTick });
      await controllerCombatant.setFlag("exalted2e", "pendingAction", {
        actionKey: "clinchHold", label: game.i18n.localize("EX2E.ClinchHold"),
        speed: 3, dvPenalty: 0, dvEffectId: null, abortable: false
      });
      break;
    }

    case "crush": {
      await heldActor.applyDamage(damage, "bashing", { unsoakable: true });
      const content = await foundry.applications.handlebars.renderTemplate(
        "systems/exalted2e/templates/chat/clinch-action.hbs",
        { subAction: "crush", controllerName: controllerActor.name, heldName: heldActor.name, damage }
      );
      await ChatMessage.create({ content, speaker: ChatMessage.getSpeaker({ actor: controllerActor }) });
      const frozenTick = clinchFreezeInitiative(controllerCombatant.initiative ?? 0, 4);
      await heldCombatant.update({ initiative: frozenTick });
      await controllerCombatant.setFlag("exalted2e", "pendingAction", {
        actionKey: "clinchCrush", label: game.i18n.localize("EX2E.ClinchCrush"),
        speed: 3, dvPenalty: 0, dvEffectId: null, abortable: false
      });
      break;
    }

    case "throw": {
      await heldActor.applyDamage(damage, "lethal");
      await heldActor.toggleStatusEffect("prone", { active: true });
      const content = await foundry.applications.handlebars.renderTemplate(
        "systems/exalted2e/templates/chat/clinch-action.hbs",
        { subAction: "throw", controllerName: controllerActor.name, heldName: heldActor.name, damage, prone: true }
      );
      await ChatMessage.create({ content, speaker: ChatMessage.getSpeaker({ actor: controllerActor }) });
      await releaseClinch(controllerCombatant, heldCombatant);
      await controllerCombatant.setFlag("exalted2e", "pendingAction", {
        actionKey: "clinchThrow", label: game.i18n.localize("EX2E.ClinchThrow"),
        speed: 3, dvPenalty: 0, dvEffectId: null, abortable: false
      });
      break;
    }

    case "release": {
      const content = await foundry.applications.handlebars.renderTemplate(
        "systems/exalted2e/templates/chat/clinch-action.hbs",
        { subAction: "release", controllerName: controllerActor.name, heldName: heldActor.name }
      );
      await ChatMessage.create({ content, speaker: ChatMessage.getSpeaker({ actor: controllerActor }) });
      await releaseClinch(controllerCombatant, heldCombatant);
      await controllerCombatant.setFlag("exalted2e", "pendingAction", {
        actionKey: "clinchRelease", label: game.i18n.localize("EX2E.ClinchRelease"),
        speed: 0, dvPenalty: 0, dvEffectId: null, abortable: false
      });
      break;
    }
  }
}

/**
 * Delete clinch flags from both combatants and lift the held actor's
 * "restrain" status.
 * Safe to call even if one flag is already absent. Also safe when the combat
 * (or a combatant) was just deleted, as in the deleteCombat and deleteCombatant
 * hooks: the flags went away with the combatant, so only live combatants get a
 * write, and the actor gets one only while it still exists. Otherwise the
 * server rejects the request ("does not exist in combats").
 */
export async function releaseClinch(controllerCombatant, heldCombatant) {
  const flagWrite = c => (isCombatantLive(c, game.combats)
    ? c.unsetFlag("exalted2e", "clinch").catch(() => {})
    : null);
  const heldActor = heldCombatant?.actor;
  await Promise.all([
    flagWrite(controllerCombatant),
    flagWrite(heldCombatant),
    isActorLive(heldActor, game.actors)
      ? heldActor.toggleStatusEffect("restrain", { active: false }).catch(() => {})
      : null,
  ]);
}
