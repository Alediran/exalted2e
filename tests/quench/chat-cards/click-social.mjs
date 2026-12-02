// tests/quench/chat-cards/click-social.mjs
// Real clicks on the social-attack card after Step 2: Spend WP to resist, Accept, Reverse,
// Disbelieve Illusion and the motivation-break Refuse / Break buttons. The card is built from the
// real template and a hand-made social record, so each test controls the exact state under test.
import { sweep } from "../_helpers/cleanup.mjs";
import { assertTestWorld } from "../_helpers/world.mjs";
import { createTempCharacter } from "../_helpers/actors.mjs";
import { waitFor, deleteNewMessages } from "../_helpers/wait.mjs";
import {
  cardButton, renderCard, captureNotify, stubExaltedFaces, overrideSettings, waitForFlag
} from "../_helpers/card-click.mjs";

const TEMPLATE = "systems/exalted2e/templates/chat/social-attack-card.hbs";
const SETTLE = () => new Promise(r => setTimeout(r, 300));
const rec = m => game.messages.get(m.id).flags.exalted2e.socialAttack;
const PRIMARY = "peripheral";

async function makePair(label) {
  const attacker = await createTempCharacter({ name: `${label}-Atk`, cha: 4, app: 2 });
  const defender = await createTempCharacter({ name: `${label}-Def`, wit: 2 });
  await attacker.update({
    "system.essence.value": 3,
    "system.motes.peripheral.value": 10, "system.motes.peripheral.max": 30
  });
  await defender.update({
    "system.essence.value": 3,
    "system.willpower.max": 8, "system.willpower.value": 8,
    "system.motes.peripheral.value": 10, "system.motes.peripheral.max": 30
  });
  return { attacker, defender };
}

/** Post a social card in the post-Step-2 "hit" state. `extra` overrides record fields. */
async function postSocial(attacker, defender, extra = {}, { appendReverse = false } = {}) {
  const record = {
    attackerId: attacker.id, defenderId: defender.id, intent: "build",
    step2Resolved: true, hit: true, wpToResist: 2, resolution: null, reversed: false,
    unnaturalInfluence: false, attackerCharmKeywords: [], isMotivationBreak: false,
    ...extra
  };
  let content = await foundry.applications.handlebars.renderTemplate(TEMPLATE, {
    ...record,
    intentLabel: "Build", attackerName: attacker.name, defenderName: defender.name,
    canDefend: false, canRespond: true, canAffordResist: true, canReverse: true, isGM: true,
    hasIllusion: record.attackerCharmKeywords.includes("Illusion"),
    canRefuse: true, canBreak: true, umiCostSum: 0, isUMI: false,
    attackerCharmNames: [], defenderIntimacies: []
  });
  if (appendReverse) content += '<button class="btn-social-reverse"></button>';
  return ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor: attacker }),
    content,
    flags: { exalted2e: { socialAttack: record } }
  });
}

export function registerClickSocial(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Social attack card click handlers", function () {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    // Fails if: Spend WP to resist stops charging the defender Willpower, stops resolving as "resisted", stops counting natural-influence drain, or the re-rendered card keeps the Accept / Resist buttons.
    it("[CHAT-CLICKSOCIAL-01] Spend WP to resist charges Willpower, resolves as resisted and counts the natural drain", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const { attacker, defender } = await makePair("Q-CS01");
      try {
        const msg = await postSocial(attacker, defender);
        const [, btn] = await cardButton(msg, ".btn-social-resist");
        assert.ok(btn, "resist button shown");
        btn.click();
        await waitForFlag(msg, "socialAttack.resolution");
        assert.equal(rec(msg).resolution.outcome, "resisted");
        assert.equal(rec(msg).resolution.wpSpentByDefender, 2);
        assert.equal(defender.system.willpower.value, 6, "8 - 2");
        await waitFor(() => defender.flags.exalted2e?.socialScene?.[attacker.id]?.wpDrainedNatural === 2);
        // The card content is re-rendered after the flag is set: wait for the Reverse button.
        await waitFor(async () => (await renderCard(msg)).querySelector(".btn-social-reverse"));
        const el = await renderCard(msg);
        assert.notOk(el.querySelector(".btn-social-resist"), "resist button gone");
        assert.notOk(el.querySelector(".btn-social-accept"), "accept button gone");
        assert.ok(el.querySelector(".btn-social-reverse"), "Reverse offered");
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: resisting with too little Willpower still spends it or resolves the attack.
    it("[CHAT-CLICKSOCIAL-02] Spend WP to resist with too little Willpower warns and changes nothing", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const { attacker, defender } = await makePair("Q-CS02");
      await defender.update({ "system.willpower.value": 1 });
      const warns = captureNotify("warn");
      try {
        const msg = await postSocial(attacker, defender, { wpToResist: 2 });
        (await renderCard(msg)).querySelector(".btn-social-resist").click();
        await waitFor(() => warns.length === 1);
        assert.equal(warns[0], game.i18n.localize("EX2E.InsufficientWillpower"));
        assert.equal(defender.system.willpower.value, 1);
        assert.notOk(rec(msg).resolution);
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: resisting unnatural influence stops adding 1 Limit for a Limit-accruing splat, or stops capping it to once per attacker per scene.
    it("[CHAT-CLICKSOCIAL-03] resisting unnatural influence adds Limit once per attacker", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const { attacker, defender } = await makePair("Q-CS03");
      await defender.update({ "system.exaltType": "solar", "system.limit": 0 });
      const infos = captureNotify("info");
      try {
        const msg = await postSocial(attacker, defender, { unnaturalInfluence: true });
        (await renderCard(msg)).querySelector(".btn-social-resist").click();
        await waitForFlag(msg, "socialAttack.resolution");
        await waitFor(() => defender.system.limit === 1);
        assert.isTrue(defender.flags.exalted2e.socialScene[attacker.id].unnaturalLimitGranted);
        assert.isAtLeast(infos.length, 1, "Limit gained notice");
        assert.notOk(defender.flags.exalted2e.socialScene[attacker.id].wpDrainedNatural, "unnatural influence is not counted as natural drain");

        const msg2 = await postSocial(attacker, defender, { unnaturalInfluence: true });
        (await renderCard(msg2)).querySelector(".btn-social-resist").click();
        await waitForFlag(msg2, "socialAttack.resolution");
        await SETTLE();
        assert.equal(defender.system.limit, 1, "a second resist from the same attacker adds no Limit");
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: Accept (build) stops resolving as accepted-narration or the card keeps offering Accept.
    it("[CHAT-CLICKSOCIAL-04] Accept on a build attack resolves as accepted narration", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const { attacker, defender } = await makePair("Q-CS04");
      try {
        const msg = await postSocial(attacker, defender);
        (await renderCard(msg)).querySelector(".btn-social-accept").click();
        await waitForFlag(msg, "socialAttack.resolution");
        assert.equal(rec(msg).resolution.outcome, "accepted-narration");
        assert.deepEqual(rec(msg).appliedInfluenceEffectIds, []);
        assert.equal(defender.system.willpower.value, 8, "no Willpower spent");
        // The card content is re-rendered after the flag is set: wait for the Reverse button.
        await waitFor(async () => (await renderCard(msg)).querySelector(".btn-social-reverse"));
        const el = await renderCard(msg);
        assert.notOk(el.querySelector(".btn-social-accept"));
        assert.ok(el.querySelector(".btn-social-reverse"));
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: Accept (erode) stops wearing down the targeted intimacy (ablation box or a strength step, depending on Conviction), or Reverse stops restoring the exact previous strength and ablation.
    it("[CHAT-CLICKSOCIAL-05] Accept on an erode attack wears the intimacy down and Reverse restores it", async () => {
      const before = new Set(game.messages.map(m => m.id));
      overrideSettings({ useIntimacyIntensity: false });
      const { attacker, defender } = await makePair("Q-CS05");
      const [intimacy] = await defender.createEmbeddedDocuments("Item", [
        { name: "Q Loyalty", type: "intimacy", system: { subject: "Q", strength: 2 } }
      ]);
      const conviction = defender.system.virtues?.conviction?.value ?? 1;
      try {
        const msg = await postSocial(attacker, defender, { intent: "erode", targetedIntimacyId: intimacy.id });
        (await renderCard(msg)).querySelector(".btn-social-accept").click();
        await waitForFlag(msg, "socialAttack.resolution");
        if (1 < conviction) {
          assert.equal(rec(msg).resolution.outcome, "accepted-ablation");
          assert.equal(defender.items.get(intimacy.id).system.ablationDamage, 1, "one ablation box filled");
          assert.equal(defender.items.get(intimacy.id).system.strength, 2, "strength unchanged");
        } else {
          assert.equal(rec(msg).resolution.outcome, "accepted-eroded");
          assert.equal(defender.items.get(intimacy.id).system.strength, 1, "strength lowered by one");
          assert.equal(defender.items.get(intimacy.id).system.ablationDamage, 0);
        }
        assert.equal(rec(msg).resolution.erodedIntimacyId, intimacy.id);

        // The handler sets the flag first and re-renders the card content after; wait for the Reverse button.
        let reverseBtn = null;
        await waitFor(async () => (reverseBtn = (await renderCard(msg)).querySelector(".btn-social-reverse")));
        reverseBtn.click();
        await waitFor(() => rec(msg).reversed === true);
        await waitFor(() => defender.items.get(intimacy.id).system.strength === 2);
        assert.equal(defender.items.get(intimacy.id).system.ablationDamage, 0, "ablation restored");
        assert.isNull(rec(msg).resolution);
        assert.isFalse(rec(msg).step2Resolved, "back to Step 2");
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: Reverse stops refunding the defender's Willpower and Excellency motes, the attacker's Excellency motes (capped at max), or stops clearing the resolution.
    it("[CHAT-CLICKSOCIAL-06] Reverse refunds Willpower and motes (capped at max) and resets the card", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const { attacker, defender } = await makePair("Q-CS06");
      await defender.update({ "system.willpower.value": 3, "system.motes.peripheral.value": 10, "system.motes.personal.value": 2 });
      await attacker.update({ "system.motes.peripheral.value": 10 });
      const expected = {
        wp:   Math.min(defender.system.willpower.max, 3 + 2),
        pri:  Math.min(defender.system.motes.peripheral.max, 10 + 3),
        sec:  Math.min(defender.system.motes.personal.max, 2 + 1),
        atk:  Math.min(attacker.system.motes.peripheral.max, 10 + 2)
      };
      try {
        const msg = await postSocial(attacker, defender, {
          resolution: { outcome: "resisted", wpSpentByDefender: 2, erodedIntimacyId: null },
          defenderMoteSpend: { primaryPool: PRIMARY, secondaryPool: "personal", fromPrimary: 3, fromSecondary: 1 },
          attackerExcMoteCost: 2, attackerMoteType: PRIMARY
        });
        const [, btn] = await cardButton(msg, ".btn-social-reverse");
        btn.click();
        await waitFor(() => rec(msg).reversed === true);
        await waitFor(() => attacker.system.motes.peripheral.value === expected.atk);
        assert.equal(defender.system.willpower.value, expected.wp, "Willpower refunded");
        assert.equal(defender.system.motes.peripheral.value, expected.pri, "primary Excellency motes refunded");
        assert.equal(defender.system.motes.personal.value, expected.sec, "secondary Excellency motes refunded");
        const r = rec(msg);
        assert.isNull(r.resolution);
        assert.isFalse(r.step2Resolved);
        assert.isNull(r.defenderMoteSpend);
        assert.isNull(r.effectiveMDV);
        assert.isNull(r.wpToResist);
        // The card content is re-rendered after the flag is set: wait for the reversed card.
        await waitFor(async () => !(await renderCard(msg)).querySelector(".btn-social-reverse"));
        const el = await renderCard(msg);
        assert.notOk(el.querySelector(".btn-social-reverse"), "no second Reverse");
        assert.ok(el.querySelector(".ex2e-card__banner--failure"), "reversed banner shown");
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: Reverse stops re-creating an intimacy that the erosion deleted, from the stored snapshot.
    it("[CHAT-CLICKSOCIAL-07] Reverse re-creates an intimacy that the attack deleted", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const { attacker, defender } = await makePair("Q-CS07");
      const [intimacy] = await defender.createEmbeddedDocuments("Item", [
        { name: "Q Gone Bond", type: "intimacy", system: { subject: "Q", strength: 1 } }
      ]);
      const snapshot = intimacy.toObject();
      await intimacy.delete();
      try {
        const msg = await postSocial(attacker, defender, {
          intent: "erode",
          resolution: {
            outcome: "accepted-eroded", wpSpentByDefender: 0, erodedIntimacyId: snapshot._id,
            erodedIntimacyStrengthBefore: 1, erodedIntimacyStrengthAfter: null, erodedIntimacyName: "Q Gone Bond",
            ablationDamageBefore: 0, ablationDamageAfter: null, intimacyDeletedOnErode: true, intimacySnapshot: snapshot
          }
        });
        (await renderCard(msg)).querySelector(".btn-social-reverse").click();
        await waitFor(() => defender.items.some(i => i.type === "intimacy" && i.name === "Q Gone Bond"));
        await waitFor(() => rec(msg).reversed === true);
        assert.equal(defender.items.filter(i => i.name === "Q Gone Bond").length, 1);
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: Reverse runs with no resolution (should warn) or runs again on an already reversed card.
    it("[CHAT-CLICKSOCIAL-08] Reverse with nothing to reverse warns, and an already reversed card ignores the click", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const { attacker, defender } = await makePair("Q-CS08");
      const warns = captureNotify("warn");
      try {
        const msg = await postSocial(attacker, defender, {}, { appendReverse: true });
        (await renderCard(msg)).querySelector(".btn-social-reverse").click();
        await waitFor(() => warns.length === 1);
        assert.equal(warns[0], game.i18n.localize("EX2E.NothingToReverse"));
        assert.isFalse(rec(msg).reversed);

        const msg2 = await postSocial(attacker, defender, {
          reversed: true, resolution: { outcome: "resisted", wpSpentByDefender: 2 }
        }, { appendReverse: true });
        (await renderCard(msg2)).querySelector(".btn-social-reverse").click();
        await SETTLE();
        assert.equal(defender.system.willpower.value, 8, "no second refund");
        assert.equal(warns.length, 1);
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: Reverse of a broken motivation stops restoring the old motivation, the permanent Willpower the refusal cost, or stops unwinding the campaign tracker.
    it("[CHAT-CLICKSOCIAL-09] Reverse of a motivation break restores the motivation and unwinds the campaign", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const { attacker, defender } = await makePair("Q-CS09");
      await defender.update({
        "system.motivation": "new motive",
        [`flags.exalted2e.motivationBreaks.${attacker.id}`]:
          { status: "broken", successfulHits: 2, attemptCount: 1, defenderPermWpSpent: 1 }
      });
      try {
        const msg = await postSocial(attacker, defender, {
          isMotivationBreak: true, targetMotivation: "new motive",
          brokenInThisAttack: true, brokenFromMotivation: "old motive",
          defenderPermWpDelta: { maxDelta: -1, valueDelta: -1 },
          resolution: { outcome: "broken", wpSpentByDefender: 0, erodedIntimacyId: null }
        });
        (await renderCard(msg)).querySelector(".btn-social-reverse").click();
        await waitFor(() => rec(msg).reversed === true);
        await waitFor(() => defender.system.motivation === "old motive");
        assert.equal(defender.system.willpower.max, 9, "permanent Willpower refunded (+1 max)");
        assert.equal(defender.system.willpower.value, 9, "and its value");
        await waitFor(() => !defender.flags.exalted2e?.motivationBreaks?.[attacker.id]);
        assert.notOk(defender.flags.exalted2e?.motivationBreaks?.[attacker.id], "campaign unset at attemptCount 0");
        assert.isFalse(rec(msg).brokenInThisAttack);
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: Refuse stops costing a permanent Willpower dot, stops recording the delta / refused outcome, or stops bumping the campaign counters.
    it("[CHAT-CLICKSOCIAL-10] Refuse Motivation Break costs permanent Willpower and records the refusal", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const { attacker, defender } = await makePair("Q-CS10");
      await defender.update({
        [`flags.exalted2e.motivationBreaks.${attacker.id}`]:
          { status: "active", successfulHits: 0, attemptCount: 1, defenderPermWpSpent: 0 }
      });
      try {
        const msg = await postSocial(attacker, defender, { isMotivationBreak: true, targetMotivation: "new motive" });
        const [, btn] = await cardButton(msg, ".btn-motivation-refuse");
        assert.ok(btn && !btn.disabled);
        btn.click();
        await waitForFlag(msg, "socialAttack.resolution");
        assert.equal(rec(msg).resolution.outcome, "break-refused");
        assert.deepEqual(rec(msg).defenderPermWpDelta, { maxDelta: -1, valueDelta: -1 });
        assert.equal(defender.system.willpower.max, 7);
        assert.equal(defender.system.willpower.value, 7);
        await waitFor(() => defender.flags.exalted2e.motivationBreaks[attacker.id].successfulHits === 1);
        assert.equal(defender.flags.exalted2e.motivationBreaks[attacker.id].defenderPermWpSpent, 1);
        // The card content is re-rendered after the flag is set: wait for the buttons to go.
        await waitFor(async () => !(await renderCard(msg)).querySelector(".btn-motivation-refuse"));
        assert.notOk((await renderCard(msg)).querySelector(".btn-motivation-refuse"), "buttons gone once resolved");
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: Break stops flipping the defender's motivation, stops remembering the old one, or stops marking the campaign broken.
    it("[CHAT-CLICKSOCIAL-11] Break Motivation flips the motivation and marks the campaign broken", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const { attacker, defender } = await makePair("Q-CS11");
      await defender.update({
        "system.motivation": "old motive",
        [`flags.exalted2e.motivationBreaks.${attacker.id}`]:
          { status: "active", successfulHits: 1, attemptCount: 2, defenderPermWpSpent: 0 }
      });
      try {
        const msg = await postSocial(attacker, defender, { isMotivationBreak: true, targetMotivation: "new motive" });
        (await renderCard(msg)).querySelector(".btn-motivation-break").click();
        await waitForFlag(msg, "socialAttack.resolution");
        assert.equal(rec(msg).resolution.outcome, "broken");
        assert.isTrue(rec(msg).brokenInThisAttack);
        assert.equal(rec(msg).brokenFromMotivation, "old motive");
        assert.equal(defender.system.motivation, "new motive");
        await waitFor(() => defender.flags.exalted2e.motivationBreaks[attacker.id].status === "broken");
        assert.equal(defender.flags.exalted2e.motivationBreaks[attacker.id].successfulHits, 2);
      } finally {
        await deleteNewMessages(before);
      }
    });

    /** Resolved card from an Illusion charm, with an Illusion marker effect on the defender. */
    async function illusionSetup(label, { withEffect = true } = {}) {
      const { attacker, defender } = await makePair(label);
      if (withEffect) {
        await defender.createEmbeddedDocuments("ActiveEffect", [{
          name: `${label} Illusion`, disabled: false,
          flags: { exalted2e: { socialInfluence: true, keyword: "Illusion" } }
        }]);
      }
      const msg = await postSocial(attacker, defender, {
        attackerCharmKeywords: ["Illusion"],
        resolution: { outcome: "accepted-narration", wpSpentByDefender: 0, erodedIntimacyId: null }
      });
      return { attacker, defender, msg };
    }

    // Fails if: Disbelieve stops removing the Illusion effect on enough successes (attacker Essence), or removes it on too few.
    it("[CHAT-CLICKSOCIAL-12] Disbelieve Illusion removes the effect on a success and keeps it on a failure", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const { defender, msg } = await illusionSetup("Q-CS12");
      try {
        const calls = await stubExaltedFaces([2, 3, 4]);       // 0 successes vs Essence 3
        const [, btn] = await cardButton(msg, ".btn-social-disbelieve");
        assert.ok(btn, "GM sees Disbelieve on an Illusion card");
        btn.click();
        await waitFor(() => calls.length === 1);
        await SETTLE();
        assert.equal(defender.effects.filter(e => e.name === "Q-CS12 Illusion").length, 1, "illusion holds");
        await waitFor(() => game.messages.filter(m => !before.has(m.id) && m.id !== msg.id).length >= 2);
        assert.ok(true, "roll card and notice posted");

        const { ExaltedRoll, ExaltedRollResult } = await import("../../../module/rolls/exalted-roll.mjs");
        ExaltedRoll.prototype.evaluate = async function () {
          return new ExaltedRollResult([10, 10], { pool: 2, foundryRoll: await new Roll("1d1").evaluate() });
        };
        (await renderCard(msg)).querySelector(".btn-social-disbelieve").click();    // 4 successes
        await waitFor(() => !defender.effects.some(e => e.name === "Q-CS12 Illusion"));
        assert.isFalse(defender.effects.some(e => e.name === "Q-CS12 Illusion"), "illusion dispelled");
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: Disbelieve rolls when the defender has no Illusion effect instead of warning.
    it("[CHAT-CLICKSOCIAL-13] Disbelieve Illusion with no Illusion effect warns and rolls nothing", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const { msg } = await illusionSetup("Q-CS13", { withEffect: false });
      const warns = captureNotify("warn");
      const calls = await stubExaltedFaces([10]);
      try {
        (await renderCard(msg)).querySelector(".btn-social-disbelieve").click();
        await waitFor(() => warns.length === 1);
        assert.equal(warns[0], game.i18n.localize("EX2E.NoIllusionAE"));
        assert.equal(calls.length, 0, "no roll");
      } finally {
        await deleteNewMessages(before);
      }
    });
  });
}
