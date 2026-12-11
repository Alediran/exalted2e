// tests/quench/live/gmpool.mjs
// Ephemeral GM roll pool: a roll prompt per user, one GM board entry in the log updated in place after each
// roll, a summary toast, and no gmRollPool chat card. With the setting off the dialog posts the card as before.
// Not covered: two users at once (one Quench client is one user). So the flow start is called with
// `recipientIds: [game.user.id]` to ask the GM client itself; the recipient rule (connected non-GM users, owners of
// a listed actor) is covered in Vitest (gmpool-start.test.mjs). The dialog test with the setting on checks the
// fallback: with no other user connected, nobody is asked and the card posts.
import { assertTestWorld }                from "../_helpers/world.mjs";
import { sweep, cleanupOnAfter }          from "../_helpers/cleanup.mjs";
import { createTempCharacter }            from "../_helpers/actors.mjs";
import { waitFor }                        from "../_helpers/wait.mjs";
import { stubRollSuccesses }              from "../_helpers/rolls.mjs";
import { GmRollPoolDialog }               from "../../../module/dialogs/gm-roll-pool-dialog.mjs";

const live = () => game.exalted2e.live;
const closeLog = () => foundry.applications.instances.get("ex2e-live-log")?.close();
const logEntries = type => live().log.entries().filter(e => e.type === type);
const messageIds = () => new Set(game.messages.contents.map(m => m.id));
const newMessages = before => game.messages.contents.filter(m => !before.has(m.id));
const poolCards = before => newMessages(before).filter(m => m.flags?.exalted2e?.gmRollPool);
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

/** Click a prompt choice until that button is gone: a click before the modal bound its handlers can be lost.
 *  When several prompts show the same choice, this answers all of them. */
async function answer(choice) {
  await waitFor(() => !!promptButton(choice));
  for (let i = 0; i < 4; i++) {
    promptButton(choice)?.click();
    try { await waitFor(() => !promptButton(choice), { timeoutMs: 2500, intervalMs: 100 }); return; }
    catch { /* click lost: try again */ }
  }
  throw new Error(`answer: the "${choice}" prompt never closed`);
}

/** Make `actor` the roller: no controlled token, and game.user.character reads as the actor (restored by sweep). */
function actAs(actor) {
  canvas?.tokens?.releaseAll?.();
  const desc = Object.getOwnPropertyDescriptor(game.user, "character");
  Object.defineProperty(game.user, "character", { value: actor, configurable: true, writable: true });
  cleanupOnAfter(() => {
    if (desc) Object.defineProperty(game.user, "character", desc);
    else delete game.user.character;
  });
}

const cardRecord = (extra = {}) => ({
  description: "Quench pool", traits: ["strength"], traitLabels: ["Strength"], traitList: "Strength", difficulty: 2, rolls: [], ...extra,
});

export function registerLiveGmPool(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Live GM roll pool", () => {
    before(assertTestWorld);
    afterEach(async () => {
      live().resetForTests?.();
      await closeLog();
      await waitFor(noPrompt).catch(() => {});
      await sweep();
    });

    // Fails if: the setting-on path posts a gmRollPool card, the prompt or board is not logged, the roll does not
    // add a row to the SAME board entry, or the player roll is not shown as a roll result in the log.
    it("[LIVE-GMPOOL-01] setting on: Roll adds a row to the one board entry and posts no pool card", async function () {
      const actor = await createTempCharacter({ name: "LiveGmPool1", str: 3 });
      actAs(actor);
      await withSetting(true, async () => {
        const before = messageIds();
        const { startGmPoolFlow } = await import("../../../module/live/gmpool-start.mjs");
        const { restore } = stubRollSuccesses([3]);
        try {
          const started = await startGmPoolFlow(cardRecord({ actorIds: [actor.id] }), { recipientIds: [game.user.id] });
          assert.isTrue(started, "the flow started");
          await waitFor(() => logEntries("gmpool.roll").length === 1);
          await waitFor(() => logEntries("gmpool.board").length === 1);
          const boardBefore = logEntries("gmpool.board")[0];
          assert.equal(boardBefore.lines.length, 1, "the board starts with a waiting line");
          await answer("roll");
          await waitFor(() => logEntries("gmpool.board")[0]?.lines.some(l => l.includes("LiveGmPool1")));
          const board = logEntries("gmpool.board");
          assert.equal(board.length, 1, "still one board entry");
          assert.equal(board[0].id, boardBefore.id, "the same entry was updated in place");
          assert.include(board[0].lines.join(" "), "LiveGmPool1", "the row names the roller");
          assert.include(board[0].lines.join(" "), "3", "the row shows the successes");
          await waitFor(() => logEntries("gmpool.summary").length === 1);
          await waitFor(() => live().flows.size === 0);
          assert.isAtLeast(live().log.entries().filter(e => e.type === "roll.result").length, 1, "the roll shows as a roll result");
        } finally { restore(); }
        assert.equal(poolCards(before).length, 0, "no gmRollPool chat card");
      });
    });

    // Fails if: pass or fail is wrong for the difficulty, or the summary does not count the pass.
    it("[LIVE-GMPOOL-02] a roll under the difficulty is a fail row and the summary counts no pass", async function () {
      const actor = await createTempCharacter({ name: "LiveGmPool2", str: 3 });
      actAs(actor);
      await withSetting(true, async () => {
        const { startGmPoolFlow } = await import("../../../module/live/gmpool-start.mjs");
        const { restore } = stubRollSuccesses([1]);
        try {
          await startGmPoolFlow(cardRecord({ actorIds: [actor.id] }), { recipientIds: [game.user.id] });
          await answer("roll");
          await waitFor(() => logEntries("gmpool.summary").length === 1);
          const row = logEntries("gmpool.board")[0].lines.find(l => l.includes("LiveGmPool2"));
          assert.equal(row, game.i18n.format("EX2E.LiveGmPoolRowFail", { name: "LiveGmPool2", successes: 1 }), "a fail row");
          const summary = logEntries("gmpool.summary")[0].lines.join(" ");
          assert.equal(summary, game.i18n.format("EX2E.LiveGmPoolSummaryLine", { passes: 0, rolled: 1, total: 1, difficulty: 2 }));
          await waitFor(() => live().flows.size === 0);
        } finally { restore(); }
      });
    });

    // Fails if: the setting-off dialog stops posting the card, or starts a flow or prompt.
    it("[LIVE-GMPOOL-03] setting off: the dialog posts the gmRollPool card and opens nothing", async function () {
      await withSetting(false, async () => {
        const before = messageIds();
        const done = GmRollPoolDialog.prompt({ description: "Quench off", difficulty: 1 });
        await waitFor(() => !!document.querySelector("#ex2e-gm-roll-pool-dialog input[name='traits'][value='strength']"));
        document.querySelector("#ex2e-gm-roll-pool-dialog input[name='traits'][value='strength']").checked = true;
        document.querySelector("#ex2e-gm-roll-pool-dialog [data-action='confirm']").click();
        assert.isTrue(await done, "the dialog resolved");
        await waitFor(() => poolCards(before).length === 1);
        cleanupOnAfter(async () => { for (const m of poolCards(before)) await m.delete(); });
        assert.equal(poolCards(before).length, 1, "the card posted");
        assert.notOk(promptButton("roll"), "no prompt");
        assert.equal(logEntries("gmpool.board").length, 0, "no board");
        assert.equal(live().flows.size, 0, "no flow");
      });
    });

    // Fails if: with the setting on and nobody to ask, the dialog posts nothing (the pool would be lost).
    it("[LIVE-GMPOOL-04] setting on but no other user connected: the card posts", async function () {
      if (game.users.some(u => u.active && !u.isGM)) this.skip();
      await withSetting(true, async () => {
        const before = messageIds();
        const done = GmRollPoolDialog.prompt({ description: "Quench nobody", difficulty: 1 });
        await waitFor(() => !!document.querySelector("#ex2e-gm-roll-pool-dialog input[name='traits'][value='strength']"));
        document.querySelector("#ex2e-gm-roll-pool-dialog input[name='traits'][value='strength']").checked = true;
        document.querySelector("#ex2e-gm-roll-pool-dialog [data-action='confirm']").click();
        assert.isTrue(await done, "the dialog resolved");
        await waitFor(() => poolCards(before).length === 1);
        cleanupOnAfter(async () => { for (const m of poolCards(before)) await m.delete(); });
        assert.equal(poolCards(before).length, 1, "the card posted");
        assert.equal(logEntries("gmpool.board").length, 0, "no board");
      });
    });
  });
}
