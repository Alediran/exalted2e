// tests/quench/live/limitbreak.mjs
// Ephemeral Limit Break and Act of Villainy prompts.
// Real entry points: the updateActor hook (an update that sets Limit to 10) and the character sheet's
// rollActOfVillainy action (with the virtue dialog answered). The Roll Exhaustion buttons stay on chat.
import { assertTestWorld }       from "../_helpers/world.mjs";
import { sweep, register, cleanupOnAfter } from "../_helpers/cleanup.mjs";
import { createTempCharacter }   from "../_helpers/actors.mjs";
import { stubRollSuccesses }     from "../_helpers/rolls.mjs";
import { waitFor }               from "../_helpers/wait.mjs";
import { _limitBreakPending }    from "../../../module/exalted2e.mjs";

const live = () => game.exalted2e.live;
const closeLog = () => foundry.applications.instances.get("ex2e-live-log")?.close();
const logEntries = type => live().log.entries().filter(e => e.type === type);
const messageIds = () => new Set(game.messages.contents.map(m => m.id));
const newMessages = before => game.messages.contents.filter(m => !before.has(m.id));
const promptButton = choice => document.querySelector(`.ex2e-live-prompt [data-choice='${choice}']`);
const hasBreakEffect = actor => actor.effects.some(e => e.flags?.exalted2e?.limitBreakEffect);

async function withSetting(value, fn) {
  const prev = game.settings.get("exalted2e", "ephemeralUi");
  await game.settings.set("exalted2e", "ephemeralUi", value);
  try { return await fn(); }
  finally {
    await closeLog();
    await game.settings.set("exalted2e", "ephemeralUi", prev);
  }
}

/** A Solar with a Compassion virtue flaw. Setting Limit to 10 afterwards is the real trigger. */
async function makeSolarWithFlaw(name, { flaw = true } = {}) {
  const actor = await createTempCharacter({ name });
  await actor.update({
    "system.exaltType": "solar",
    "system.virtues.compassion.value": 3,
    "system.willpower.max": 10,
    "system.willpower.value": 5,
  });
  if (flaw) {
    const [item] = await actor.createEmbeddedDocuments("Item", [{
      name: "Q Torment", type: "virtueflaw",
      system: { baseVirtue: "compassion", description: "Test flaw." },
    }]);
    register(item);
  }
  return actor;
}

/** The real Act of Villainy entry: the sheet action, with the virtue dialog answered (Compassion + Conviction). */
async function startVillainy(actor) {
  const { CharacterSheet } = await import("../../../module/sheets/actor/character-sheet.mjs");
  const DialogV2 = foundry.applications.api.DialogV2;
  const origPrompt = DialogV2.prompt;
  cleanupOnAfter(() => { DialogV2.prompt = origPrompt; });
  DialogV2.prompt = async config => config.ok.callback(null, { form: { elements: {
    "virtue-compassion": { checked: true },
    "virtue-conviction": { checked: true },
    "virtue-temperance": { checked: false },
    "virtue-valor":      { checked: false },
    stunt:               { value: "0" },
  } } });
  try { await CharacterSheet.DEFAULT_OPTIONS.actions.rollActOfVillainy.call({ actor }, null, null); }
  finally { DialogV2.prompt = origPrompt; }
}

async function makeVillain(name, limit = 8) {
  const actor = await createTempCharacter({ name });
  await actor.update({
    "system.limit": limit,
    "system.virtues.compassion.value": 2,
    "system.virtues.conviction.value": 3,
  });
  return actor;
}

export function registerLiveLimitBreak(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Live limit break and act of villainy", () => {
    before(assertTestWorld);
    afterEach(async () => {
      _limitBreakPending.clear();
      live().resetForTests?.();
      await closeLog();
      await waitFor(() => document.querySelectorAll(".ex2e-live-prompt").length === 0).catch(() => {});
      await sweep();
    });

    // Fails if: with the setting on the break still posts a card, or no Full/Partial prompt appears.
    it("[LIVE-LIMIT-01] setting on: Limit 10 opens a Full/Partial prompt and posts no card", async function () {
      await withSetting(true, async () => {
        const actor = await makeSolarWithFlaw("LiveL1");
        const before = messageIds();
        await actor.update({ "system.limit": 10 });
        await waitFor(() => !!promptButton("full"));
        assert.ok(promptButton("partial"), "Partial is offered");
        assert.equal(newMessages(before).filter(m => m.flags?.exalted2e?.limitBreak).length, 0, "no limit break card");
        assert.equal(logEntries("limit.break").length, 1, "the prompt is logged");
      });
    });

    // Fails if: Full does not reset Limit, give the Willpower, or stamp the break effect.
    it("[LIVE-LIMIT-02] Full Break resets Limit, regains Willpower, stamps the break effect and logs it", async function () {
      await withSetting(true, async () => {
        const actor = await makeSolarWithFlaw("LiveL2");
        await actor.update({ "system.limit": 10 });
        await waitFor(() => !!promptButton("full"));
        promptButton("full").click();
        await waitFor(() => logEntries("limit.breakResult").length === 1);
        assert.equal(actor.system.limit, 0, "Limit reset");
        assert.equal(actor.system.willpower.value, 8, "5 + Compassion 3");
        assert.isTrue(hasBreakEffect(actor), "break effect stamped");
        assert.equal(actor.effects.filter(e => e.flags?.exalted2e?.limitBreakEffect).length, 1, "stamped once");
        await waitFor(() => live().flows.size === 0);
      });
    });

    // Fails if: Partial changes Willpower, or skips the Limit reset or the break effect.
    it("[LIVE-LIMIT-03] Partial Control resets Limit and stamps the effect without Willpower", async function () {
      await withSetting(true, async () => {
        const actor = await makeSolarWithFlaw("LiveL3");
        await actor.update({ "system.limit": 10 });
        await waitFor(() => !!promptButton("partial"));
        promptButton("partial").click();
        await waitFor(() => logEntries("limit.breakResult").length === 1);
        assert.equal(actor.system.limit, 0, "Limit reset");
        assert.equal(actor.system.willpower.value, 5, "Willpower unchanged");
        assert.isTrue(hasBreakEffect(actor), "break effect stamped");
      });
    });

    // Fails if: with the setting off the break card is no longer posted, or a prompt opens.
    it("[LIVE-LIMIT-04] setting off: the Limit Break card is posted and no prompt opens", async function () {
      await withSetting(false, async () => {
        const actor = await makeSolarWithFlaw("LiveL4");
        const before = messageIds();
        await actor.update({ "system.limit": 10 });
        await waitFor(() => newMessages(before).some(m => m.flags?.exalted2e?.limitBreak?.actorId === actor.id));
        newMessages(before).forEach(register);
        assert.notOk(promptButton("full"), "no prompt");
        assert.equal(logEntries("limit.break").length, 0, "nothing logged");
      });
    });

    // Fails if: the informational no-flaw card still posts a ChatMessage with the setting on.
    it("[LIVE-LIMIT-05] setting on, no Virtue Flaw: a toast and log entry replace the note card", async function () {
      await withSetting(true, async () => {
        const actor = await makeSolarWithFlaw("LiveL5", { flaw: false });
        const before = messageIds();
        await actor.update({ "system.limit": 10 });
        await waitFor(() => logEntries("declaration.limitBreakNoFlaw").length === 1);
        assert.equal(newMessages(before).filter(m => m.flags?.exalted2e?.limitBreak).length, 0, "no card");
        assert.notOk(promptButton("full"), "no prompt without a flaw");
      });
    });

    // Fails if: the Act of Villainy still posts its card with the setting on, or no Roll prompt appears.
    it("[LIVE-LIMIT-06] Act of Villainy, setting on: the sheet action opens a Roll/Skip prompt and posts no card", async function () {
      await withSetting(true, async () => {
        const actor = await makeVillain("LiveL6");
        const before = messageIds();
        await startVillainy(actor);
        await waitFor(() => !!promptButton("roll"));
        assert.ok(promptButton("skip"), "Skip is offered");
        assert.equal(newMessages(before).filter(m => m.flags?.exalted2e?.actOfVillainy).length, 0, "no villainy card");
        assert.equal(logEntries("villainy.roll").length, 1, "the prompt is logged");
        promptButton("skip").click();
        await waitFor(() => live().flows.size === 0);
      });
    });

    // Fails if: Roll does not use the shared roll and Limit update (Limit 8, 3 successes -> 5).
    it("[LIVE-LIMIT-07] Act of Villainy Roll lowers Limit by the successes and logs the result", async function () {
      await withSetting(true, async () => {
        const actor = await makeVillain("LiveL7", 8);
        const stub = stubRollSuccesses([3], { fallback: 0 });
        await startVillainy(actor);
        await waitFor(() => !!promptButton("roll"));
        promptButton("roll").click();
        await waitFor(() => logEntries("villainy.result").length === 1);
        assert.equal(actor.system.limit, 5, "8 - 3");
        assert.equal(stub.calls[0].pool, 5, "Compassion 2 + Conviction 3");
        assert.equal(logEntries("villainy.result")[0].title,
          game.i18n.format("EX2E.LiveVillainyResult", { actor: actor.name, successes: 3 }));
        await waitFor(() => live().flows.size === 0);
      });
    });

    // Fails if: Skip rolls or changes Limit, or leaves the flow open.
    it("[LIVE-LIMIT-08] Act of Villainy Skip rolls nothing and leaves Limit alone", async function () {
      await withSetting(true, async () => {
        const actor = await makeVillain("LiveL8", 8);
        const stub = stubRollSuccesses([], { fallback: 3 });
        await startVillainy(actor);
        await waitFor(() => !!promptButton("skip"));
        promptButton("skip").click();
        await waitFor(() => logEntries("limit.notice").length === 1);
        assert.equal(actor.system.limit, 8, "Limit unchanged");
        assert.equal(stub.calls.length, 0, "no dice rolled");
        await waitFor(() => live().flows.size === 0);
      });
    });

    // Fails if: with the setting off the Act of Villainy card is no longer posted.
    it("[LIVE-LIMIT-09] Act of Villainy, setting off: the card is posted and no prompt opens", async function () {
      await withSetting(false, async () => {
        const actor = await makeVillain("LiveL9");
        const before = messageIds();
        await startVillainy(actor);
        await waitFor(() => newMessages(before).some(m => m.flags?.exalted2e?.actOfVillainy));
        newMessages(before).forEach(register);
        assert.notOk(promptButton("roll"), "no prompt");
        assert.equal(logEntries("villainy.roll").length, 0, "nothing logged");
      });
    });
  });
}
