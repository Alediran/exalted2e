// tests/quench/live/social.mjs
// Ephemeral social attacks (intents build, erode, compel, break-motivation): toast, Step 2 prompt, Resist or Accept
// prompt (Refuse or Break for a Motivation Break) and a result toast with Undo, no chat card. An Illusion charm adds a
// GM-only Disbelieve prompt after the result. Setting off posts the card.
// Real entry point: ExaltedRoll.rollSocialAttack, with the Step 2 dialog stubbed and the real modal buttons clicked.
import { assertTestWorld }                from "../_helpers/world.mjs";
import { sweep, register, cleanupOnAfter } from "../_helpers/cleanup.mjs";
import { createTempCharacter }            from "../_helpers/actors.mjs";
import { createTempCharm }                from "../_helpers/charms.mjs";
import { addIntimacy, addMotivation }     from "../_helpers/intimacies.mjs";
import { stubStep2SocialDefense }         from "../_helpers/dialogs.mjs";
import { waitFor }                        from "../_helpers/wait.mjs";

const live = () => game.exalted2e.live;
const closeLog = () => foundry.applications.instances.get("ex2e-live-log")?.close();
const logEntries = type => live().log.entries().filter(e => e.type === type);
const messageIds = () => new Set(game.messages.contents.map(m => m.id));
const newMessages = before => game.messages.contents.filter(m => !before.has(m.id));
const promptButton = choice => document.querySelector(`.ex2e-live-prompt [data-choice='${choice}']`);
const noPrompt = () => document.querySelectorAll(".ex2e-live-prompt").length === 0;
const socialCards = before => newMessages(before).filter(m => m.flags?.exalted2e?.socialAttack);

async function withSetting(value, fn) {
  const prev = game.settings.get("exalted2e", "ephemeralUi");
  await game.settings.set("exalted2e", "ephemeralUi", value);
  try { return await fn(); }
  finally {
    await closeLog();
    await game.settings.set("exalted2e", "ephemeralUi", prev);
  }
}

/** Set the world intimacy-intensity setting for one test; restored by sweep. */
async function useIntensitySetting(value) {
  const prev = game.settings.get("exalted2e", "useIntimacyIntensity");
  if (prev === value) return;
  cleanupOnAfter(() => game.settings.set("exalted2e", "useIntimacyIntensity", prev));
  await game.settings.set("exalted2e", "useIntimacyIntensity", value);
}

/** Attacker and defender with Essence 5 and defender Willpower 5/5 (same fixture as the card tests). */
async function setupSocialFixture({ attackerOpts = {}, defenderOpts = {} } = {}) {
  const attacker = await createTempCharacter({ name: "LiveSmooth", cha: 4, app: 2, ...attackerOpts });
  const defender = await createTempCharacter({ name: "LiveMark", wit: 2, ...defenderOpts });
  await attacker.update({
    "system.essence.value": 5,
    "system.abilities.presence.value":      3,
    "system.abilities.performance.value":   3,
    "system.abilities.investigation.value": 3,
    "system.abilities.bureaucracy.value":   3,
  });
  await defender.update({
    "system.essence.value":   5,
    "system.willpower.value": 5,
    "system.willpower.max":   5,
  });
  return { attacker, defender };
}

/**
 * Click a prompt choice until that button is gone: a click before the modal bound its handlers can be lost.
 * Each round waits 2.5s for the button to close before clicking again.
 */
async function answer(choice) {
  await waitFor(() => !!promptButton(choice));
  for (let i = 0; i < 4; i++) {
    promptButton(choice)?.click();
    try { await waitFor(() => !promptButton(choice), { timeoutMs: 2500, intervalMs: 100 }); return; }
    catch { /* click lost: try again */ }
  }
  throw new Error(`answer: the "${choice}" prompt never closed`);
}

/** Post the social attack through the real entry point. Returns its return value (null when ephemeral). */
async function attack(attacker, defender, extra = {}) {
  const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
  return ExaltedRoll.rollSocialAttack(attacker, {
    defender, attribute: "charisma", ability: "presence",
    intent: "build", subject: "Friendship", claims: {}, stuntDice: 40,
    ...extra,
  });
}

/** The Step 2 answer used by every ephemeral test: no charms, no Excellency. */
const stubNoDefense = () => stubStep2SocialDefense([{ charmIds: [], firstExcDice: 0, secondExcSucc: 0, moteType: "peripheral" }]);

/** Run attack -> defend -> (resist | accept) and return the result log entry. */
async function runToResult(attacker, defender, choice, extra = {}) {
  await stubNoDefense();
  await attack(attacker, defender, extra);
  await answer("defend");
  await waitFor(() => !!promptButton(choice));
  await answer(choice);
  return await waitFor(() => logEntries("social.result")[0]);
}

export function registerLiveSocial(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Live social attacks", () => {
    before(assertTestWorld);
    afterEach(async () => {
      live().resetForTests?.();
      await closeLog();
      await waitFor(noPrompt).catch(() => {});
      await sweep();
    });

    // Fails if: with the setting on the attack still posts a socialAttack chat card, the rolled/result toasts are not logged,
    // or the result entry loses its social Undo data.
    it("[LIVE-SOCIAL-01] setting on, hit then Accept: logs social.rolled and social.result with social Undo, posts no card", async function () {
      this.timeout(30000);
      await withSetting(true, async () => {
        const { attacker, defender } = await setupSocialFixture();
        const before = messageIds();
        const entry = await runToResult(attacker, defender, "accept");
        assert.equal(logEntries("social.rolled").length, 1, "the attack toast is logged once");
        assert.equal(entry.undo?.kind, "social", "the result carries social Undo data");
        assert.equal(entry.undo.record.defenderId, defender.id, "the Undo record names the defender");
        assert.equal(entry.undo.record.attackerId, attacker.id, "the Undo record names the attacker");
        assert.ok(entry.undo.record.resolution, "a hit that was accepted has a resolution");
        assert.match(String(entry.undo.record.resolution.outcome), /^accepted/, "outcome is an accepted one");
        assert.equal(socialCards(before).length, 0, "no socialAttack chat card was posted");
        await waitFor(() => live().flows.size === 0);
      });
    });

    // Fails if: Resist stops spending the Willpower the card path spends, or the result reports another outcome.
    it("[LIVE-SOCIAL-02] setting on, hit then Resist: Willpower drops by the amount spent and the outcome is resisted", async function () {
      this.timeout(30000);
      await withSetting(true, async () => {
        const { attacker, defender } = await setupSocialFixture();
        const entry = await runToResult(attacker, defender, "resist");
        const res = entry.undo.record.resolution;
        assert.equal(res.outcome, "resisted", "outcome is resisted");
        assert.isAbove(res.wpSpentByDefender, 0, "a 40 stunt dice hit costs Willpower to resist");
        await waitFor(() => defender.system.willpower.value === 5 - res.wpSpentByDefender);
        assert.equal(defender.system.willpower.value, 5 - res.wpSpentByDefender, "Willpower dropped by the amount spent");
      });
    });

    // Fails if: the social Undo does not run, or it does not give the spent Willpower back.
    it("[LIVE-SOCIAL-03] setting on, Undo after Resist: undo returns true and Willpower is back at 5", async function () {
      this.timeout(30000);
      await withSetting(true, async () => {
        const { attacker, defender } = await setupSocialFixture();
        const entry = await runToResult(attacker, defender, "resist");
        const spent = entry.undo.record.resolution.wpSpentByDefender;
        await waitFor(() => defender.system.willpower.value === 5 - spent);
        const ok = await live().undo({ id: entry.id, title: entry.title, undo: entry.undo });
        assert.isTrue(ok, "undo ran");
        await waitFor(() => defender.system.willpower.value === 5);
        assert.equal(defender.system.willpower.value, 5, "Willpower is restored");
      });
    });

    // Fails if: Accept on an erode attack stops adding ablation to the targeted intimacy, or Undo stops restoring it.
    it("[LIVE-SOCIAL-04] setting on, erode with an intimacy: Accept adds one ablation box, Undo restores it", async function () {
      this.timeout(30000);
      await withSetting(true, async () => {
        await useIntensitySetting(false);
        const { attacker, defender } = await setupSocialFixture();
        await defender.update({
          "system.virtues.conviction.value":   3,
          "system.virtues.conviction.current": 3,
        });
        const intimacy = await addIntimacy(defender, { name: "Live Tie", positive: false, strength: 3, ablationDamage: 0 });
        const entry = await runToResult(attacker, defender, "accept", {
          intent: "erode", subject: intimacy.name, claims: { opposingIntimacyId: intimacy.id },
        });
        assert.equal(entry.undo.record.resolution.outcome, "accepted-ablation", "boxes not full: ablation only");
        await waitFor(() => defender.items.get(intimacy.id)?.system.ablationDamage === 1);
        assert.equal(defender.items.get(intimacy.id).system.strength, 3, "strength untouched while boxes are not full");

        const ok = await live().undo({ id: entry.id, title: entry.title, undo: entry.undo });
        assert.isTrue(ok, "undo ran");
        await waitFor(() => defender.items.get(intimacy.id)?.system.ablationDamage === 0);
        assert.equal(defender.items.get(intimacy.id).system.ablationDamage, 0, "ablation is back at 0");
      });
    });

    // Fails if: a miss opens a Resist or Accept prompt, or the result does not report the miss.
    it("[LIVE-SOCIAL-05] setting on, miss: the result is a miss and no resolve prompt appears", async function () {
      this.timeout(30000);
      await withSetting(true, async () => {
        // One die against a high Dodge MDV: (WP 5 + Wits 5 + Integrity)/2 is at least 5, and one die gives at most 2 successes.
        const { attacker, defender } = await setupSocialFixture({ attackerOpts: { cha: 1 }, defenderOpts: { wit: 5 } });
        await attacker.update({ "system.abilities.presence.value": 0 });
        await stubNoDefense();
        await attack(attacker, defender, { stuntDice: 0 });
        await answer("defend");
        const entry = await waitFor(() => logEntries("social.result")[0]);
        assert.equal(entry.undo?.kind, "social", "the miss result still carries Undo data");
        assert.equal(entry.undo.record.resolution, null, "a miss has no resolution");
        assert.include(entry.title, game.i18n.localize("EX2E.LiveSocialOutcomeMiss"), "the result title names the miss");
        assert.isTrue(noPrompt(), "no Resist or Accept prompt is open");
        assert.equal(logEntries("social.resolve").length, 0, "no resolve prompt was logged");
      });
    });

    // Fails if: Break Motivation stops running as a flow (posts the card instead), Break stops changing the
    // Motivation, or Undo stops restoring it.
    it("[LIVE-SOCIAL-06] setting on, break-motivation then Break: Motivation changes, no card, Undo restores it", async function () {
      this.timeout(30000);
      await withSetting(true, async () => {
        const { attacker, defender } = await setupSocialFixture();
        await addMotivation(defender, "Reclaim my throne");
        const before = messageIds();
        const entry = await runToResult(attacker, defender, "break", {
          intent: "break-motivation", subject: undefined, targetMotivation: "Submit to the conqueror",
        });
        assert.equal(entry.undo.record.resolution.outcome, "broken", "outcome is broken");
        assert.isTrue(entry.undo.record.brokenInThisAttack, "the Undo record knows the Motivation broke");
        assert.equal(entry.undo.record.brokenFromMotivation, "Reclaim my throne", "the Undo record keeps the old Motivation");
        await waitFor(() => defender.system.motivation === "Submit to the conqueror");
        assert.equal(defender.system.motivation, "Submit to the conqueror", "the Motivation changed");
        assert.equal(socialCards(before).length, 0, "no socialAttack chat card was posted");
        assert.equal(logEntries("social.rolled").length, 1, "the attack toast is logged");

        const ok = await live().undo({ id: entry.id, title: entry.title, undo: entry.undo });
        assert.isTrue(ok, "undo ran");
        await waitFor(() => defender.system.motivation === "Reclaim my throne");
        assert.equal(defender.system.motivation, "Reclaim my throne", "the Motivation is restored");
      });
    });

    // Fails if: with the setting off the attack stops posting the card with its Step 2 button, or logs live entries.
    it("[LIVE-SOCIAL-07] setting off: posts the socialAttack card with the Step 2 button and logs nothing", async function () {
      this.timeout(30000);
      await withSetting(false, async () => {
        const { attacker, defender } = await setupSocialFixture();
        const before = messageIds();
        const card = await attack(attacker, defender);
        if (card) register(card);
        const cards = socialCards(before);
        assert.equal(cards.length, 1, "the socialAttack card was posted");
        assert.include(cards[0].content, "btn-social-step2", "the card has the Step 2 button");
        assert.equal(logEntries("social.rolled").length, 0, "nothing was logged");
        assert.isTrue(noPrompt(), "no prompt opened");
      });
    });

    // Fails if: Refuse stops costing 1 permanent Willpower, or Undo stops giving it back.
    it("[LIVE-SOCIAL-08] setting on, break-motivation then Refuse: permanent Willpower drops by 1, Undo restores it", async function () {
      this.timeout(30000);
      await withSetting(true, async () => {
        const { attacker, defender } = await setupSocialFixture();
        await addMotivation(defender, "Reclaim my throne");
        const entry = await runToResult(attacker, defender, "refuse", {
          intent: "break-motivation", subject: undefined, targetMotivation: "Submit to the conqueror",
        });
        assert.equal(entry.undo.record.resolution.outcome, "break-refused", "outcome is break-refused");
        await waitFor(() => defender.system.willpower.max === 4);
        assert.equal(defender.system.willpower.max, 4, "permanent Willpower max dropped by 1");
        assert.equal(defender.system.motivation, "Reclaim my throne", "the Motivation did not change");

        const ok = await live().undo({ id: entry.id, title: entry.title, undo: entry.undo });
        assert.isTrue(ok, "undo ran");
        await waitFor(() => defender.system.willpower.max === 5);
        assert.equal(defender.system.willpower.max, 5, "permanent Willpower is restored");
      });
    });

    /** An Illusion charm on the attacker, used through the real dialog option `charmIds`. */
    async function illusionAttack(attacker, defender) {
      const charm = await createTempCharm(attacker, {
        name: "Live Mirage", charmType: "supplemental", ability: "presence", duration: "instant", keywords: ["Illusion"], cost: {},
      });
      await stubNoDefense();
      await attack(attacker, defender, { charmIds: [charm.id] });
      await answer("defend");
      await answer("accept");
      return await waitFor(() => logEntries("social.result")[0]);
    }

    // Fails if: an Accept that stamped an Illusion marker stops asking the GM, the prompt comes before the result
    // toast, or Skip leaves the marker removed or the flow open.
    it("[LIVE-SOCIAL-09] setting on, Illusion charm then Accept: GM prompt after the result, Skip keeps the effect", async function () {
      this.timeout(40000);
      await withSetting(true, async () => {
        const { attacker, defender } = await setupSocialFixture();
        const entry = await illusionAttack(attacker, defender);
        assert.isAbove(entry.undo.record.appliedInfluenceEffectIds.length, 0, "an Illusion marker was stamped");
        await waitFor(() => !!promptButton("roll"));
        assert.isOk(promptButton("skip"), "the prompt offers Skip");
        await answer("skip");
        await waitFor(() => live().flows.size === 0);
        assert.isTrue(defender.effects.some(e => e.flags?.exalted2e?.keyword === "Illusion"), "the Illusion effect is still there");
      });
    });

    // Fails if: Roll Disbelieve stops running the shared roll (no roll card or notice) or the flow never ends.
    it("[LIVE-SOCIAL-10] setting on, Illusion charm then Roll Disbelieve: the roll posts and the flow ends", async function () {
      this.timeout(40000);
      await withSetting(true, async () => {
        const { attacker, defender } = await setupSocialFixture();
        await defender.update({ "system.attributes.perception.value": 5, "system.abilities.investigation.value": 5 });
        await illusionAttack(attacker, defender);
        await waitFor(() => !!promptButton("roll"));
        // With the setting on, the roll and its notice are toasts and log entries, not ChatMessages.
        const before = new Set(live().log.entries().map(e => e.id));
        await answer("roll");
        await waitFor(() => live().log.entries().some(e => !before.has(e.id)));
        assert.isOk(live().log.entries().some(e => !before.has(e.id)), "the Disbelieve roll or its notice was logged");
        await waitFor(() => live().flows.size === 0);
      });
    });
  });
}
