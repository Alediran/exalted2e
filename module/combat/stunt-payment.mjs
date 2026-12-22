import { aggregateStuntPayouts, pickHighestStunt } from "./stunt-math.mjs";
import { presentCard, stuntRewardSpec } from "../live/declarations.mjs";
import { ex2eWait } from "../apps/ex2e-dialog.mjs";

/**
 * Single banking entry point used by every stunt-bearing roll site.
 *
 * Branches:
 *   - actor.type !== "character"     → no-op (NPC has no structured pools)
 *   - reward.stunt < 1               → no-op
 *   - in combat with this actor      → keep the highest stunt on a temporal effect
 *                                      that is paid when the DV refreshes (errata)
 *   - else                           → pay immediately
 *
 * @param {Actor} actor
 * @param {{stunt:number, advancesMotivation:boolean, rewardKind:"motes"|"willpower", sourceMessageId?:string}} reward
 */
export async function bankStuntReward(actor, reward) {
  if (!actor || actor.type !== "character") return;
  if (!reward || (Number(reward.stunt) || 0) < 1) return;

  // A three-die stunt lets the player pick the Stunt XP award or the Essence/Willpower refund.
  // The prompt is not awaited: it never holds up the roll, the turn or the combat.
  if (Number(reward.stunt) >= 3) {
    resolveThreeDieStunt(actor, reward).catch(err => console.error("exalted2e | stunt choice failed", err));
    return;
  }

  await _bankRefund(actor, reward);
}

/**
 * Ask the player to pick the reward of a three-die stunt, then apply it.
 * "xp" stores the Stunt XP award on the actor (no refund). Any other answer,
 * including closing the prompt, gives the normal Essence/Willpower refund.
 *
 * @param {Actor} actor
 * @param {object} reward
 * @param {(actor:Actor)=>Promise<"xp"|"refund">} [choose]
 */
export async function resolveThreeDieStunt(actor, reward, choose = promptStuntChoice) {
  const choice = await choose(actor);
  if (choice === "xp") {
    await actor.setFlag("exalted2e", "xpStuntPending", true);
    ui.notifications?.info(game.i18n.format("EX2E.StuntChoiceXpTaken", { name: actor.name }));
    return "xp";
  }
  await _bankRefund(actor, reward);
  return "refund";
}

/** The choice dialog. Resolves to "xp" or "refund". */
export async function promptStuntChoice(actor) {
  const t = k => game.i18n.localize(k);
  const result = await ex2eWait({
    window:  { title: t("EX2E.StuntChoiceTitle") },
    content: `<p>${game.i18n.format("EX2E.StuntChoiceBody", { name: actor.name })}</p>`,
    buttons: [
      { action: "xp",     label: t("EX2E.StuntChoiceXp"),     default: true },
      { action: "refund", label: t("EX2E.StuntChoiceRefund") },
    ],
  });
  return result === "xp" ? "xp" : "refund";
}

async function _bankRefund(actor, reward) {
  const combatant = (game.combats?.contents ?? [])
    .flatMap(c => c.combatants?.contents ?? [])
    .find(c => c.actorId === actor.id) ?? null;

  if (combatant) {
    await _recordPendingStunt(actor, {
      stunt:              Number(reward.stunt) || 0,
      advancesMotivation: !!reward.advancesMotivation,
      rewardKind:         reward.rewardKind === "willpower" ? "willpower" : "motes",
      sourceMessageId:    reward.sourceMessageId ?? null
    });
    return;
  }

  await payStuntRewardImmediate(actor, reward);
}

/**
 * Out-of-combat single-shot payout. Builds a one-element rewards array,
 * runs the aggregate math against actor pool headroom, applies one
 * actor.update, and posts the chat card.
 *
 * @param {Actor} actor
 * @param {{stunt:number, advancesMotivation:boolean, rewardKind:"motes"|"willpower"}} reward
 */
export async function payStuntRewardImmediate(actor, reward) {
  if (!actor || actor.type !== "character") return;
  const stunt = Number(reward?.stunt) || 0;
  if (stunt < 1) return;

  const headroom = _readHeadroom(actor);
  const agg = aggregateStuntPayouts({
    rewards: [{
      stunt,
      advancesMotivation: !!reward.advancesMotivation,
      rewardKind:         reward.rewardKind === "willpower" ? "willpower" : "motes"
    }],
    ...headroom
  });

  await _applyAggregate(actor, agg);
  await _postCard(actor, agg);
}

/**
 * Pay the pending stunt reward when the DV refreshes. The pending reward is a
 * temporal effect on the actor (flags.exalted2e.stuntReward). Only the single
 * highest stunt is paid. Reads the old combatant flag too, so a fight that
 * started before this change still pays out. No-op when nothing is pending,
 * so it is safe to call unconditionally. Call it BEFORE the DV refresh deletes
 * the effect.
 *
 * @param {Combatant} combatant
 */
export async function payPendingStuntRewards(combatant) {
  if (!combatant) return;
  const actor = combatant.actor;
  const legacy = combatant.getFlag("exalted2e", "pendingStuntRewards") ?? [];
  const effects = _stuntEffects(actor);
  const legacyList = Array.isArray(legacy) ? legacy : [];
  if (effects.length === 0 && legacyList.length === 0) return;

  const records = [...effects.map(e => e.flags.exalted2e.stuntReward), ...legacyList];

  if (actor?.type === "character") {
    const best = pickHighestStunt(records);
    if (best) {
      const agg = aggregateStuntPayouts({ rewards: [best], ..._readHeadroom(actor) });
      await _applyAggregate(actor, agg);
      await _postCard(actor, agg);
    }
  }
  if (effects.length > 0) {
    await actor.deleteEmbeddedDocuments("ActiveEffect", effects.map(e => e.id));
  }
  if (legacyList.length > 0) {
    await combatant.update({ "flags.exalted2e.-=pendingStuntRewards": null });
  }
}

// ── internals ─────────────────────────────────────────────────────────

function _stuntEffects(actor) {
  return (actor?.effects ?? []).filter(e => e.flags?.exalted2e?.stuntReward);
}

/** Keep one pending-stunt effect per actor, holding the highest stunt so far. */
async function _recordPendingStunt(actor, record) {
  const existing = _stuntEffects(actor)[0] ?? null;
  const name = game.i18n.format("EX2E.StuntRewardPending", { n: record.stunt });
  if (!existing) {
    await actor.createEmbeddedDocuments("ActiveEffect", [{
      name,
      img: "icons/svg/upgrade.svg",
      flags: { exalted2e: { stuntReward: record, dvRefreshable: true } },
      disabled: false,
      transfer: false
    }]);
    return;
  }
  const kept = pickHighestStunt([existing.flags.exalted2e.stuntReward, record]);
  if (kept === record) {
    await existing.update({ name, "flags.exalted2e.stuntReward": record });
  }
}

function _readHeadroom(actor) {
  const motes = actor.system?.motes ?? {};
  const wp    = actor.system?.willpower ?? {};
  const personal = motes.personal ?? { value: 0, max: 0 };
  const peripheral = motes.peripheral ?? { value: 0, max: 0 };
  return {
    personalAvailable:   Math.max(0, (Number(personal.max)   || 0) - (Number(personal.value)   || 0)),
    peripheralAvailable: Math.max(0, (Number(peripheral.max) || 0) - (Number(peripheral.value) || 0)),
    willpowerAvailable:  Math.max(0, (Number(wp.max)         || 0) - (Number(wp.value)         || 0))
  };
}

async function _applyAggregate(actor, agg) {
  const updates = {};
  if (agg.toPersonal > 0) {
    const cur = Number(actor.system.motes.personal.value) || 0;
    updates["system.motes.personal.value"] = cur + agg.toPersonal;
  }
  if (agg.toPeripheral > 0) {
    const cur = Number(actor.system.motes.peripheral.value) || 0;
    updates["system.motes.peripheral.value"] = cur + agg.toPeripheral;
  }
  if (agg.toWillpower > 0) {
    const cur = Number(actor.system.willpower.value) || 0;
    updates["system.willpower.value"] = cur + agg.toWillpower;
  }
  if (Object.keys(updates).length > 0) {
    await actor.update(updates);
  }
}

async function _postCard(actor, agg) {
  const hasWaste = agg.wastedMotes > 0 || agg.wastedWillpower > 0;
  const context = {
    actorName:       actor.name,
    rewards:         agg.perRecord,
    hasWaste,
    wastedMotes:     agg.wastedMotes,
    wastedWillpower: agg.wastedWillpower
  };
  await presentCard(
    t => stuntRewardSpec(context, t),
    async () => {
      const content = await foundry.applications.handlebars.renderTemplate(
        "systems/exalted2e/templates/chat/stunt-reward.hbs",
        context
      );
      await ChatMessage.create({
        content,
        speaker: ChatMessage.getSpeaker({ actor })
      });
    }
  );
}
