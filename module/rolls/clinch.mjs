import { ExaltedRoll } from "./exalted-roll.mjs";
import { clinchOutcome, clinchDamageDice, clinchFreezeInitiative } from "./clinch-math.mjs";
import { isActorLive, isCombatantLive } from "../helpers/doc-liveness.mjs";
import { presentOrLegacy, liveAudience, liveFormat, liveFacade } from "../live/gate.mjs";
import { clinchControlFields, clinchActionFields } from "../live/builders.mjs";
import { isAttackEphemeralReady } from "../live/attack-support.mjs";
import { relayActorOp } from "../combat/foreign-writes-game.mjs";
import { runCombatantOp } from "./clinch-relay.mjs";

// The held side may belong to another player. Writes the controller cannot make go through the active GM.
const relayCombatantOp = (combatant, op, args, local) => runCombatantOp({
  user: game.user, activeGM: game.users?.activeGM ?? null, combatant, op, args, local,
  emit: payload => game.socket.emit("system.exalted2e", payload),
  warn: () => ui.notifications?.warn(game.i18n.localize("EX2E.ForeignWriteNoGm")),
});
const freezeHeld = (heldCombatant, value) =>
  relayCombatantOp(heldCombatant, "setInitiative", { value }, () => heldCombatant.update({ initiative: value }));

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

  // The result is a chat card, or a toast and session log entry when the ephemeral UI is on.
  const ephemeral = !!liveFacade()?.isEnabled?.() && isAttackEphemeralReady();
  const report = async view => {
    const postCard = async () => {
      const content = await foundry.applications.handlebars.renderTemplate(
        "systems/exalted2e/templates/chat/clinch-action.hbs", view);
      return ChatMessage.create({ content, speaker: ChatMessage.getSpeaker({ actor: controllerActor }) });
    };
    if (!ephemeral) return postCard();
    return presentOrLegacy(
      () => clinchActionFields(view, { audience: liveAudience([controllerActor, heldActor]), t: liveFormat }),
      postCard);
  };

  switch (subAction) {
    case "hold": {
      await report({ subAction: "hold", controllerName: controllerActor.name, heldName: heldActor.name });
      // +4 (speed 3 + 1) so held lands one tick *behind* where the controller
      // will be after advanceCurrentByTicks(3), preventing a tick tie.
      const frozenTick = clinchFreezeInitiative(controllerCombatant.initiative ?? 0, 4);
      await freezeHeld(heldCombatant, frozenTick);
      await controllerCombatant.setFlag("exalted2e", "pendingAction", {
        actionKey: "clinchHold", label: game.i18n.localize("EX2E.ClinchHold"),
        speed: 3, dvPenalty: 0, dvEffectId: null, abortable: false
      });
      break;
    }

    case "crush": {
      await relayActorOp(heldActor, "applyDamage", { amount: damage, type: "bashing", unsoakable: true },
        () => heldActor.applyDamage(damage, "bashing", { unsoakable: true }));
      await report({ subAction: "crush", controllerName: controllerActor.name, heldName: heldActor.name, damage });
      const frozenTick = clinchFreezeInitiative(controllerCombatant.initiative ?? 0, 4);
      await freezeHeld(heldCombatant, frozenTick);
      await controllerCombatant.setFlag("exalted2e", "pendingAction", {
        actionKey: "clinchCrush", label: game.i18n.localize("EX2E.ClinchCrush"),
        speed: 3, dvPenalty: 0, dvEffectId: null, abortable: false
      });
      break;
    }

    case "throw": {
      await relayActorOp(heldActor, "applyDamage", { amount: damage, type: "lethal", unsoakable: false },
        () => heldActor.applyDamage(damage, "lethal"));
      await relayActorOp(heldActor, "toggleStatus", { status: "prone", active: true },
        () => heldActor.toggleStatusEffect("prone", { active: true }));
      await report({ subAction: "throw", controllerName: controllerActor.name, heldName: heldActor.name, damage, prone: true });
      await releaseClinch(controllerCombatant, heldCombatant);
      await controllerCombatant.setFlag("exalted2e", "pendingAction", {
        actionKey: "clinchThrow", label: game.i18n.localize("EX2E.ClinchThrow"),
        speed: 3, dvPenalty: 0, dvEffectId: null, abortable: false
      });
      break;
    }

    case "release": {
      await report({ subAction: "release", controllerName: controllerActor.name, heldName: heldActor.name });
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
    ? relayCombatantOp(c, "clearClinch", {}, () => c.unsetFlag("exalted2e", "clinch")).catch(() => {})
    : null);
  const heldActor = heldCombatant?.actor;
  await Promise.all([
    flagWrite(controllerCombatant),
    flagWrite(heldCombatant),
    isActorLive(heldActor, game.actors)
      ? relayActorOp(heldActor, "toggleStatus", { status: "restrain", active: false },
          () => heldActor.toggleStatusEffect("restrain", { active: false })).catch(() => {})
      : null,
  ]);
}
