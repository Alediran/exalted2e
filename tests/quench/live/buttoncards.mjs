// tests/quench/live/buttoncards.mjs
// Ephemeral button cards: the DB flux card, the Gremlin Syndrome alert and the declared Flurry card become
// prompt modals. Real entry points: the updateActor hook (anima tier, Dissonance 10) and the quickbar's
// Flurry button wiring (ActionQuickbar#_wire, with the declaration dialog answered).
// The GM roll pool card stays on chat: other users' rolls edit that one card in place.
import { assertTestWorld, getTestScene } from "../_helpers/world.mjs";
import { sweep, cleanupOnAfter }         from "../_helpers/cleanup.mjs";
import { createTempCharacter }           from "../_helpers/actors.mjs";
import { placeToken }                    from "../_helpers/scenes.mjs";
import { startTempCombat }               from "../_helpers/combat.mjs";
import { stubNotify }                    from "../_helpers/stubs.mjs";
import { stubUserTargets }               from "../_helpers/rolls.mjs";
import { waitFor }                       from "../_helpers/wait.mjs";
import { _gremlinPending }               from "../../../module/combat/gremlin-syndrome.mjs";

const live = () => game.exalted2e.live;
const closeLog = () => foundry.applications.instances.get("ex2e-live-log")?.close();
const logEntries = type => live().log.entries().filter(e => e.type === type);
const messageIds = () => new Set(game.messages.contents.map(m => m.id));
const newMessages = before => game.messages.contents.filter(m => !before.has(m.id));
const promptButton = choice => document.querySelector(`.ex2e-live-prompt [data-choice='${choice}']`);
const noPrompt = () => document.querySelectorAll(".ex2e-live-prompt").length === 0;

async function withSetting(value, fn) {
  const prev = game.settings.get("exalted2e", "ephemeralUi");
  await game.settings.set("exalted2e", "ephemeralUi", value);
  try { return await fn(); }
  finally {
    await closeLog();
    await game.settings.set("exalted2e", "ephemeralUi", prev);
  }
}

/** A Dragon-Blooded character. Raising scenePeripheral across the Burning threshold is the real flux trigger. */
async function makeTerrestrial(name) {
  const actor = await createTempCharacter({ name });
  await actor.update({ "system.exaltType": "terrestrial", "system.essence.value": 3 });
  return actor;
}
async function triggerFlux(actor) {
  const { settlePendingFluxRuns } = await import("../../../module/hooks/actor-lifecycle.mjs");
  await actor.update({ "system.scenePeripheral": 11 }, { scenePeripheralBefore: 10 });
  await settlePendingFluxRuns();
}

/** An Alchemical character with a token. Dissonance 10 is the real Gremlin Syndrome trigger. */
async function makeAlchemical(name) {
  const actor = await createTempCharacter({ name });
  await actor.update({ "system.exaltType": "alchemical" });
  const token = await placeToken(actor, getTestScene());
  await token.update({ disposition: CONST.TOKEN_DISPOSITIONS.FRIENDLY });
  return { actor, token };
}

/**
 * The real Flurry declaration: the quickbar wiring, with the declaration dialog answered and a stub for the
 * attack roll. `_wire` is called on a stand-in `this` whose root holds the Flurry button.
 */
async function declareFlurry(actor, combatant, combat, { attacks = 2 } = {}) {
  const { ActionQuickbar } = await import("../../../module/ui/action-quickbar.mjs");
  const { FlurryDeclarationDialog } = await import("../../../module/dialogs/flurry-declaration-dialog.mjs");
  const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
  const calls = [];
  const origRoll = ExaltedRoll.rollAttack;
  const origPrompt = FlurryDeclarationDialog.prompt;
  cleanupOnAfter(() => { ExaltedRoll.rollAttack = origRoll; FlurryDeclarationDialog.prompt = origPrompt; });
  ExaltedRoll.rollAttack = async (a, weaponId, opts) => { calls.push({ actorId: a.id, weaponId, modeIndex: opts.modeIndex }); return { ephemeral: true }; };
  FlurryDeclarationDialog.prompt = async () => ({
    actions: Array.from({ length: attacks }, (_, i) => ({
      name: `Q Strike ${i + 1}`, speed: 5, dvMod: 1, isAttack: true, weaponId: `q-weapon-${i + 1}`, modeIndex: i,
    })),
    count: attacks, dicePenalty: attacks - 1, speed: 5, dvPenalty: attacks - 1,
  });
  const root = document.createElement("div");
  root.innerHTML = `<button class="qb-flurry"></button>`;
  const self = { _root: root, _clearPendingAction: async () => {} };
  ActionQuickbar.prototype._wire.call(self, combat, combatant);
  root.querySelector(".qb-flurry").click();
  return { calls };
}

async function flurrySetup(name) {
  const actor = await createTempCharacter({ name });
  await placeToken(actor, getTestScene());
  const combat = await startTempCombat([actor]);
  const combatant = combat.combatants.find(c => c.actorId === actor.id);
  return { actor, combat, combatant };
}

export function registerLiveButtonCards(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Live button cards (flux, gremlin, flurry)", () => {
    before(assertTestWorld);
    afterEach(async () => {
      _gremlinPending.clear();
      live().resetForTests?.();
      await closeLog();
      await waitFor(noPrompt).catch(() => {});
      await sweep();
    });

    // Fails if: with the setting on the flux still posts a card, or no Apply prompt appears for the GM.
    it("[LIVE-BTN-01] flux, setting on: the anima tier opens an Apply/Skip prompt and posts no card", async function () {
      await withSetting(true, async () => {
        const actor = await makeTerrestrial("LiveB1");
        const before = messageIds();
        await triggerFlux(actor);
        await waitFor(() => !!promptButton("apply"));
        assert.ok(promptButton("skip"), "Skip is offered");
        assert.equal(newMessages(before).filter(m => m.flags?.exalted2e?.dbFlux).length, 0, "no flux card");
        assert.equal(logEntries("flux.apply").length, 1, "the prompt is logged");
        promptButton("skip").click();
        await waitFor(() => live().flows.size === 0);
      });
    });

    // Fails if: Apply stops using the shared flux step (1 lethal to targeted non-Terrestrials) or logs no result.
    it("[LIVE-BTN-02] flux Apply hurts the targeted actor for 1 lethal and logs the result", async function () {
      await withSetting(true, async () => {
        const actor = await makeTerrestrial("LiveB2");
        // The tier that fires at scenePeripheral 11 spares targets that have lethal soak, so the target needs none.
        const solar = await createTempCharacter({ name: "LiveB2Solar", sta: 0 });
        await solar.update({ "system.exaltType": "solar" });
        assert.equal(solar.system.totalSoak?.lethal ?? 0, 0, "the target has no lethal soak");
        stubUserTargets([solar]);
        await triggerFlux(actor);
        await waitFor(() => !!promptButton("apply"));
        promptButton("apply").click();
        await waitFor(() => logEntries("flux.result").length === 1);
        assert.equal(solar.system.health.lethal, 1, "1 lethal");
        assert.equal(logEntries("flux.result")[0].title,
          game.i18n.format("EX2E.LiveFluxApplied", { actor: actor.name, count: 1 }));
        await waitFor(() => live().flows.size === 0);
      });
    });

    // Fails if: Apply with nothing targeted loses the card instead of posting it so the GM can retry.
    it("[LIVE-BTN-03] flux Apply with no targets posts the chat card as a fallback", async function () {
      await withSetting(true, async () => {
        const actor = await makeTerrestrial("LiveB3");
        stubUserTargets([]);
        stubNotify("warn");
        const before = messageIds();
        await triggerFlux(actor);
        await waitFor(() => !!promptButton("apply"));
        promptButton("apply").click();
        await waitFor(() => newMessages(before).some(m => m.flags?.exalted2e?.dbFlux?.actorId === actor.id));
        newMessages(before).forEach(m => m.delete());
        await waitFor(() => live().flows.size === 0);
      });
    });

    // Fails if: with the setting off the flux card is no longer posted, or a prompt opens.
    it("[LIVE-BTN-04] flux, setting off: the card is posted and no prompt opens", async function () {
      await withSetting(false, async () => {
        const actor = await makeTerrestrial("LiveB4");
        const before = messageIds();
        await triggerFlux(actor);
        await waitFor(() => newMessages(before).some(m => m.flags?.exalted2e?.dbFlux?.actorId === actor.id));
        newMessages(before).forEach(m => m.delete());
        assert.notOk(promptButton("apply"), "no prompt");
        assert.equal(logEntries("flux.apply").length, 0, "nothing logged");
      });
    });

    // Fails if: with the setting on Dissonance 10 still posts the whisper card, or no Convert prompt appears.
    it("[LIVE-BTN-05] gremlin, setting on: Dissonance 10 opens a Convert/Skip prompt and posts no card", async function () {
      await withSetting(true, async () => {
        const { actor } = await makeAlchemical("LiveB5");
        const before = messageIds();
        await actor.update({ "system.splat.alchemical.dissonance": 10 });
        await waitFor(() => !!promptButton("convert"));
        assert.ok(promptButton("skip"), "Skip is offered");
        assert.equal(newMessages(before).filter(m => m.flags?.exalted2e?.gremlinSyndrome).length, 0, "no alert card");
        assert.equal(logEntries("gremlin.convert").length, 1, "the prompt is logged");
        promptButton("skip").click();
        await waitFor(() => live().flows.size === 0);
      });
    });

    // Fails if: Convert stops turning the actor's tokens Hostile or stops posting the gremlinConverted notice.
    it("[LIVE-BTN-06] gremlin Convert sets the token Hostile and logs the notice", async function () {
      await withSetting(true, async () => {
        const { actor, token } = await makeAlchemical("LiveB6");
        await actor.update({ "system.splat.alchemical.dissonance": 10 });
        await waitFor(() => !!promptButton("convert"));
        promptButton("convert").click();
        await waitFor(() => logEntries("notice.gremlinConverted").length === 1);
        await waitFor(() => token.disposition === CONST.TOKEN_DISPOSITIONS.HOSTILE);
        await waitFor(() => live().flows.size === 0);
      });
    });

    // Fails if: Skip changes a token, or leaves the flow open.
    it("[LIVE-BTN-07] gremlin Skip leaves the token alone", async function () {
      await withSetting(true, async () => {
        const { actor, token } = await makeAlchemical("LiveB7");
        await actor.update({ "system.splat.alchemical.dissonance": 10 });
        await waitFor(() => !!promptButton("skip"));
        promptButton("skip").click();
        await waitFor(() => logEntries("button.notice").length === 1);
        assert.equal(token.disposition, CONST.TOKEN_DISPOSITIONS.FRIENDLY, "unchanged");
        await waitFor(() => live().flows.size === 0);
      });
    });

    // Fails if: with the setting off the Gremlin alert card is no longer posted.
    it("[LIVE-BTN-08] gremlin, setting off: the alert card is posted and no prompt opens", async function () {
      await withSetting(false, async () => {
        const { actor } = await makeAlchemical("LiveB8");
        const before = messageIds();
        await actor.update({ "system.splat.alchemical.dissonance": 10 });
        await waitFor(() => newMessages(before).some(m => m.flags?.exalted2e?.gremlinSyndrome?.actorId === actor.id));
        newMessages(before).forEach(m => m.delete());
        assert.notOk(promptButton("convert"), "no prompt");
        assert.equal(logEntries("gremlin.convert").length, 0, "nothing logged");
      });
    });

    // Fails if: the declared flurry still posts its card with the setting on, or the prompt lists the wrong attacks.
    it("[LIVE-BTN-09] flurry, setting on: declaring opens a prompt with one choice per attack and posts no card", async function () {
      await withSetting(true, async () => {
        const { actor, combat, combatant } = await flurrySetup("LiveB9");
        const before = messageIds();
        await declareFlurry(actor, combatant, combat);
        await waitFor(() => !!promptButton("0"));
        assert.ok(promptButton("1"), "second attack offered");
        assert.ok(promptButton("done"), "Done offered");
        assert.equal(newMessages(before).filter(m => m.content?.includes("ex2e-flurry-card")).length, 0, "no flurry card");
        assert.equal(logEntries("flurry.attack").length, 1, "the prompt is logged");
        promptButton("done").click();
        await waitFor(() => live().flows.size === 0);
      });
    });

    // Fails if: a chosen attack stops going through rollAttack with its weapon and mode, or the used attack is offered again.
    it("[LIVE-BTN-10] flurry attacks fire one by one: each choice rolls once and the prompt shrinks", async function () {
      await withSetting(true, async () => {
        const { actor, combat, combatant } = await flurrySetup("LiveB10");
        const { calls } = await declareFlurry(actor, combatant, combat);
        await waitFor(() => !!promptButton("0"));
        promptButton("0").click();
        await waitFor(() => calls.length === 1 && !!promptButton("1") && !promptButton("0"));
        assert.deepEqual(calls[0], { actorId: actor.id, weaponId: "q-weapon-1", modeIndex: 0 });
        promptButton("1").click();
        await waitFor(() => calls.length === 2);
        assert.deepEqual(calls[1], { actorId: actor.id, weaponId: "q-weapon-2", modeIndex: 1 });
        await waitFor(() => live().flows.size === 0);
        assert.ok(noPrompt(), "no prompt once every attack is used");
      });
    });

    // Fails if: Done fires an attack, or leaves the flow open.
    it("[LIVE-BTN-11] flurry Done closes the prompt without attacking", async function () {
      await withSetting(true, async () => {
        const { actor, combat, combatant } = await flurrySetup("LiveB11");
        const { calls } = await declareFlurry(actor, combatant, combat);
        await waitFor(() => !!promptButton("done"));
        promptButton("done").click();
        await waitFor(() => logEntries("button.notice").length === 1);
        assert.equal(calls.length, 0, "no attack rolled");
        await waitFor(() => live().flows.size === 0);
      });
    });

    // Fails if: with the setting off the flurry card is no longer posted with its attack buttons.
    it("[LIVE-BTN-12] flurry, setting off: the card is posted with attack buttons and no prompt opens", async function () {
      await withSetting(false, async () => {
        const { actor, combat, combatant } = await flurrySetup("LiveB12");
        const before = messageIds();
        await declareFlurry(actor, combatant, combat);
        await waitFor(() => newMessages(before).some(m => m.content?.includes("btn-flurry-attack")));
        newMessages(before).forEach(m => m.delete());
        assert.notOk(promptButton("0"), "no prompt");
        assert.equal(logEntries("flurry.attack").length, 0, "nothing logged");
      });
    });
  });
}
