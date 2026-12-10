import { evaluateCharmFormula } from "../../documents/item.mjs";
import { checkHazardImmunity } from "../../helpers/hazard-immunity.mjs";
import { hazardAction, hazardPoolSize, hazardTraumaLine } from "./hazard-math.mjs";
import { postNotice } from "../../helpers/notice-cards.mjs";
import { cardActorKeyId } from "../../helpers/card-state.mjs";
import { startResistFlow } from "../../live/resist-start.mjs";

export class HazardDamageBehaviorType extends foundry.data.regionBehaviors.RegionBehaviorType {

  static defineSchema() {
    const fields = foundry.data.fields;
    return {
      damagePool:       new fields.StringField({ initial: "5", blank: false }),
      traumaType:       new fields.StringField({ initial: "bashing",
                          choices: ["bashing", "lethal", "aggravated"] }),
      resistDifficulty: new fields.NumberField({ initial: 3, integer: true, min: 0 }),
      damageOnEntry:    new fields.BooleanField({ initial: false }),
      isSupernatural:   new fields.BooleanField({ initial: false }),
    };
  }

  // Foundry calls these with the system model as `this`
  // (RegionBehavior#_handleRegionEvent): fields are this.<field>,
  // this.parent is the behavior document, this.parent.parent the Region.
  static events = {
    [CONST.REGION_EVENTS.TOKEN_ENTER]:      this.#onTokenEnter,
    [CONST.REGION_EVENTS.TOKEN_TURN_START]: this.#onTurnStart,
  };

  static async #onTokenEnter(event) {
    if (!this.damageOnEntry) return;
    await HazardDamageBehaviorType.#applyOrPrompt.call(this, event.data.token);
  }

  static async #onTurnStart(event) {
    await HazardDamageBehaviorType.#applyOrPrompt.call(this, event.data.token);
  }

  // Only the active GM executes this; the posted ChatMessage appears for everyone.
  static async #applyOrPrompt(tokenDoc) {
    if (!game.user.isActiveGM) return;
    const actor = tokenDoc?.actor;
    if (!actor) return;

    const action = hazardAction({
      immune:           checkHazardImmunity(actor, this.isSupernatural),
      hasPlayerOwner:   actor.hasPlayerOwner,
      resistDifficulty: this.resistDifficulty,
    });

    if (action === "immune") {
      const hazardName = this.parent?.parent?.name ?? "Hazard";
      await postNotice("hazardImmune", { actor: actor.name, hazard: hazardName }, { actor });
      return;
    }

    if (action === "resist") {
      await HazardDamageBehaviorType.#postResistanceCard.call(this, actor);
    } else {
      await HazardDamageBehaviorType.#rollAndApply.call(this, actor);
    }
  }

  static async #rollAndApply(actor) {
    const { ExaltedRoll } = await import("../../rolls/exalted-roll.mjs");
    const hazardName = this.parent?.parent?.name ?? "Hazard";
    const rollData   = actor.getRollData?.() ?? {};
    const poolSize   = hazardPoolSize(this.damagePool, rollData, evaluateCharmFormula);
    const roll       = new ExaltedRoll({
      pool:       poolSize,
      flavor:     hazardName,
      actorName:  actor.name,
      cardFamily: "combat",
    });
    const result = await roll.evaluate();
    await result.present({ actor, speaker: ChatMessage.getSpeaker({ actor }) });
    if (result.successes > 0) {
      await actor.applyDamage(result.successes, this.traumaType);
    }
    await postNotice("hazardDamage", {
      actor:      actor.name,
      hits:       result.successes,
      traumaType: this.traumaType,
      hazard:     hazardName,
    }, { actor });
  }

  static async #postResistanceCard(actor) {
    const hazardName = this.parent?.parent?.name ?? "Hazard";
    const regionId   = this.parent?.parent?.id   ?? "";
    const behaviorId = this.parent?.id            ?? "";
    const traumaLine = hazardTraumaLine(this.traumaType, game.i18n);
    // Ephemeral UI: a prompt to the actor's owners and the GMs replaces the card (no ChatMessage).
    // Only the active GM runs this, so the GM owns the flow.
    if (startResistFlow({
      kind: "hazard", actor,
      data: {
        hazardName, actorId: cardActorKeyId(actor), actorName: actor.name,
        damagePool: this.damagePool, traumaType: this.traumaType, traumaLine, difficulty: this.resistDifficulty,
      },
    })) return;
    const content    = await foundry.applications.handlebars.renderTemplate(
      "systems/exalted2e/templates/chat/hazard-resistance.hbs",
      {
        hazardName,
        actorId:     cardActorKeyId(actor),
        regionId,
        behaviorId,
        damagePool:  this.damagePool,
        traumaType:  this.traumaType,
        traumaLine,
        difficulty:  this.resistDifficulty,
      }
    );
    await ChatMessage.create({
      content,
      speaker: ChatMessage.getSpeaker({ actor }),
    });
  }
}
