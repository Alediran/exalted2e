// tests/quench/live/gm-triggers.mjs
// Ephemeral GM-triggered prompts. Blasphemy alert (postBlasphemyAlert, called when an Infernal activates a
// Blasphemy charm): a GM-only Roll Sensing / Skip prompt instead of the whisper card. With the setting on there
// is no ChatMessage: the prompt and the notices are log entries and toasts.
// Mass combat attack: the result is a toast and each unit involved gets a Roll Exhaustion / Skip prompt for its
// owners and the GMs; with the setting off the chat card keeps its Roll Exhaustion buttons.
import { assertTestWorld }       from "../_helpers/world.mjs";
import { sweep }                 from "../_helpers/cleanup.mjs";
import { createTempCharacter }   from "../_helpers/actors.mjs";
import { waitFor }               from "../_helpers/wait.mjs";
import { stubEvaluateSuccesses } from "../_helpers/mass-combat.mjs";

const live = () => game.exalted2e.live;
const closeLog = () => foundry.applications.instances.get("ex2e-live-log")?.close();
const logEntries = type => live().log.entries().filter(e => e.type === type);
const messageIds = () => new Set(game.messages.contents.map(m => m.id));
const newMessages = before => game.messages.contents.filter(m => !before.has(m.id));
const promptButton = choice => document.querySelector(`.ex2e-live-prompt [data-choice='${choice}']`);
const noPrompt = () => document.querySelectorAll(".ex2e-live-prompt").length === 0;
const isAlertCard = m => String(m.content ?? "").includes("blasphemy-alert");
const isMassCard = m => !!m.flags?.exalted2e?.massCombatAttack;
const makeUnit = name => Actor.create({
  name, type: "unit",
  system: { magnitude: { value: 5, max: 5 }, drill: 1, might: 2, endurance: 2, morale: 3 },
});

async function withSetting(value, fn) {
  const prev = game.settings.get("exalted2e", "ephemeralUi");
  await game.settings.set("exalted2e", "ephemeralUi", value);
  try { return await fn(); }
  finally {
    await closeLog();
    await game.settings.set("exalted2e", "ephemeralUi", prev);
  }
}

/** The alert only reads the charm's name and image, so a plain stand-in is enough. */
const fakeCharm = { name: "Quench Blasphemy Charm", img: "icons/svg/aura.svg" };

export function registerLiveGmTriggers(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Live GM prompts (Blasphemy alert)", () => {
    before(assertTestWorld);
    afterEach(async () => {
      live().resetForTests?.();
      await closeLog();
      await waitFor(noPrompt).catch(() => {});
      await sweep();
    });

    // Fails if: with the setting on the alert still posts a whisper card, or no Roll Sensing prompt appears.
    it("[LIVE-GMTRIG-01] blasphemy, setting on: a Roll Sensing / Skip prompt opens and no card is posted", async function () {
      await withSetting(true, async () => {
        const actor = await createTempCharacter({ name: "LiveG1" });
        const before = messageIds();
        const { postBlasphemyAlert } = await import("../../../module/rolls/blasphemy.mjs");
        await postBlasphemyAlert(actor, fakeCharm);
        await waitFor(() => !!promptButton("roll"));
        assert.ok(promptButton("skip"), "Skip is offered");
        assert.equal(newMessages(before).filter(isAlertCard).length, 0, "no alert card");
        assert.equal(logEntries("blasphemy.alert").length, 1, "the prompt is logged");
        promptButton("skip").click();
        await waitFor(() => live().flows.size === 0);
      });
    });

    // Fails if: Skip rolls anything, posts a card, or leaves no notice in the log.
    it("[LIVE-GMTRIG-02] blasphemy Skip logs the skipped notice and posts no card", async function () {
      await withSetting(true, async () => {
        const actor = await createTempCharacter({ name: "LiveG2" });
        const before = messageIds();
        const { postBlasphemyAlert } = await import("../../../module/rolls/blasphemy.mjs");
        await postBlasphemyAlert(actor, fakeCharm);
        await waitFor(() => !!promptButton("skip"));
        promptButton("skip").click();
        await waitFor(() => logEntries("button.notice").length === 1);
        assert.equal(logEntries("button.notice")[0].title,
          game.i18n.format("EX2E.LiveBlasphemySkipped", { actor: actor.name }));
        assert.equal(newMessages(before).filter(isAlertCard).length, 0, "no alert card");
        await waitFor(() => live().flows.size === 0);
      });
    });

    // Fails if: Roll Sensing stops calling the shared sensing roll, or the answered prompt leaves the flow open.
    it("[LIVE-GMTRIG-03] blasphemy Roll Sensing runs the sensing roll and ends the flow", async function () {
      await withSetting(true, async () => {
        const actor = await createTempCharacter({ name: "LiveG3" });
        const { postBlasphemyAlert } = await import("../../../module/rolls/blasphemy.mjs");
        await postBlasphemyAlert(actor, fakeCharm);
        await waitFor(() => !!promptButton("roll"));
        promptButton("roll").click();
        await waitFor(() => live().flows.size === 0);
        assert.equal(logEntries("button.notice").length, 0, "answered, not skipped");
        assert.notOk(promptButton("roll"), "the prompt is closed");
      });
    });

    // Fails if: with the setting off the whisper card is no longer posted, or a prompt opens.
    it("[LIVE-GMTRIG-04] blasphemy, setting off: the alert card is posted and no prompt opens", async function () {
      await withSetting(false, async () => {
        const actor = await createTempCharacter({ name: "LiveG4" });
        const before = messageIds();
        const { postBlasphemyAlert } = await import("../../../module/rolls/blasphemy.mjs");
        await postBlasphemyAlert(actor, fakeCharm);
        await waitFor(() => newMessages(before).some(isAlertCard));
        newMessages(before).forEach(m => m.delete());
        assert.notOk(promptButton("roll"), "no prompt");
        assert.equal(logEntries("blasphemy.alert").length, 0, "nothing logged");
      });
    });
  });

  describe("Live GM prompts (mass combat Roll Exhaustion)", () => {
    before(assertTestWorld);
    afterEach(async () => {
      live().resetForTests?.();
      await closeLog();
      await waitFor(noPrompt).catch(() => {});
      await sweep();
    });

    // Fails if: with the setting on the attack still posts a card, the result is not logged, a unit gets no Exhaustion
    // prompt, Roll stops running the exhaustion roll, or Skip stops logging the skipped notice.
    it("[LIVE-GMTRIG-05] mass attack, setting on: result toast, one Exhaustion prompt per unit, Roll and Skip work", async function () {
      const { rollMassCombatAttack } = await import("../../../module/rolls/mass-combat-roll.mjs");
      const atk = await makeUnit("LiveG5 Attacker");
      const def = await makeUnit("LiveG5 Defender");
      try {
        await withSetting(true, async () => {
          const before = messageIds();
          const restore = stubEvaluateSuccesses([8, 6, 0]);
          try { await rollMassCombatAttack(atk, { explicitTargetActor: def }); } finally { restore(); }
          assert.equal(newMessages(before).filter(isMassCard).length, 0, "no mass combat card");
          assert.equal(logEntries("mass.attack").length, 1, "the result is logged");
          assert.include(logEntries("mass.attack")[0].title, "LiveG5 Attacker");
          await waitFor(() => !!promptButton("roll"));
          assert.equal(logEntries("exhaustion.roll").length, 2, "one prompt per unit");
          assert.ok(promptButton("skip"), "Skip is offered");
          // Roll for the first unit: its unit action result is logged.
          promptButton("roll").click();
          await waitFor(() => logEntries("declaration.unitAction").some(e => e.title === game.i18n.localize("EX2E.RollExhaustion")));
          // Skip the second.
          await waitFor(() => !!promptButton("skip"));
          promptButton("skip").click();
          await waitFor(() => logEntries("button.notice").length === 1);
          assert.match(logEntries("button.notice")[0].title, /LiveG5 (Attacker|Defender)/);
          await waitFor(() => live().flows.size === 0);
          assert.equal(newMessages(before).filter(isMassCard).length, 0, "still no mass combat card");
        });
      } finally { await atk.delete(); await def.delete(); }
    });

    // Fails if: with the setting off the card stops carrying one Roll Exhaustion button per unit, or a prompt opens.
    it("[LIVE-GMTRIG-06] mass attack, setting off: the card keeps both Roll Exhaustion buttons and no prompt opens", async function () {
      const { rollMassCombatAttack } = await import("../../../module/rolls/mass-combat-roll.mjs");
      const atk = await makeUnit("LiveG6 Attacker");
      const def = await makeUnit("LiveG6 Defender");
      try {
        await withSetting(false, async () => {
          const before = messageIds();
          const restore = stubEvaluateSuccesses([8, 6, 0]);
          try { await rollMassCombatAttack(atk, { explicitTargetActor: def }); } finally { restore(); }
          const cards = newMessages(before).filter(isMassCard);
          assert.equal(cards.length, 1, "the card is posted");
          const buttons = String(cards[0].content).match(/data-action="roll-exhaustion"/g) ?? [];
          assert.equal(buttons.length, 2, "one Roll Exhaustion button per unit");
          cards.forEach(m => m.delete());
          assert.notOk(promptButton("roll"), "no prompt");
          assert.equal(logEntries("exhaustion.roll").length, 0, "nothing logged");
          assert.equal(logEntries("mass.attack").length, 0, "nothing logged");
        });
      } finally { await atk.delete(); await def.delete(); }
    });
  });
}
