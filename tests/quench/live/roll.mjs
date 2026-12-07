// tests/quench/live/roll.mjs
import { assertTestWorld }       from "../_helpers/world.mjs";
import { sweep }                 from "../_helpers/cleanup.mjs";
import { createTempCharacter }   from "../_helpers/actors.mjs";

const live = () => game.exalted2e.live;

async function withSetting(value, fn) {
  const prev = game.settings.get("exalted2e", "ephemeralUi");
  await game.settings.set("exalted2e", "ephemeralUi", value);
  try { return await fn(); }
  finally { await game.settings.set("exalted2e", "ephemeralUi", prev); }
}

export function registerLiveRoll(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Live plain rolls", () => {
    before(() => assertTestWorld());
    afterEach(async () => { live().resetForTests?.(); await sweep(); });

    // Fails if: with the setting on, a plain roll still posts a ChatMessage.
    it("[LIVE-ROLL-01] setting on: rollPool posts no ChatMessage and logs a roll.result", async function () {
      const actor = await createTempCharacter({ name: "LiveRoller" });
      await withSetting(true, async () => {
        const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
        const before = game.messages.size;
        const result = await ExaltedRoll.rollPool(actor, { pool: 5, flavor: "Quench live roll" });
        assert.ok(result, "the result is still returned");
        assert.equal(game.messages.size, before, "no ChatMessage created");
        const entry = live().log.entries().find(e => e.type === "roll.result" && e.title === "Quench live roll");
        assert.ok(entry, "log has the roll");
        assert.ok(entry.lines.some(l => l.includes("5d10")), "pool line present");
      });
    });

    // Fails if: with the setting off, the roll stops posting its chat card.
    it("[LIVE-ROLL-02] setting off: rollPool still posts the chat card", async function () {
      const actor = await createTempCharacter({ name: "LiveRollerOff" });
      await withSetting(false, async () => {
        const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
        const before = game.messages.size;
        await ExaltedRoll.rollPool(actor, { pool: 3, flavor: "Quench chat roll" });
        assert.equal(game.messages.size, before + 1, "one ChatMessage created");
        assert.equal(live().log.entries().filter(e => e.title === "Quench chat roll").length, 0, "nothing logged");
      });
    });

    // Fails if: a toast is not pushed for a plain roll, or it lacks the result line.
    it("[LIVE-ROLL-03] setting on: a toast shows the roll", async function () {
      const actor = await createTempCharacter({ name: "LiveRollerToast" });
      await withSetting(true, async () => {
        const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
        await ExaltedRoll.rollPool(actor, { pool: 4, flavor: "Quench toast roll" });
        const toast = live().toasts.visible().find(t => t.title === "Quench toast roll");
        assert.ok(toast, "toast queued");
        assert.ok(toast.lines.length >= 2, "actor and result lines");
      });
    });

    // Fails if: ephemeral mode stops calling Dice So Nice, or shows the toast before the dice stop.
    it("[LIVE-ROLL-04] setting on: the 3D dice play first, then the toast appears; setting off: no direct call", async function () {
      const actor = await createTempCharacter({ name: "LiveRollerDice" });
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      const prev = game.dice3d;
      const calls = [];
      let toastSeenDuringAnimation = null;
      game.dice3d = {
        showForRoll: async (roll, user, sync, users) => {
          calls.push({ roll, user, sync, users });
          toastSeenDuringAnimation = live().toasts.visible().some(t => t.title === "Quench dice roll");
        },
      };
      try {
        await withSetting(true, async () => {
          await ExaltedRoll.rollPool(actor, { pool: 3, flavor: "Quench dice roll" });
        });
        assert.equal(calls.length, 1, "showForRoll called once");
        assert.equal(calls[0].sync, true, "synchronised");
        assert.ok(calls[0].roll?.terms?.length, "an evaluated Roll was passed");
        assert.ok(calls[0].users.includes(game.user.id), "the roller is in the audience");
        assert.equal(toastSeenDuringAnimation, false, "toast not shown until the dice finish");
        assert.ok(live().toasts.visible().some(t => t.title === "Quench dice roll"), "toast shown after");

        calls.length = 0;
        await withSetting(false, async () => {
          await ExaltedRoll.rollPool(actor, { pool: 3, flavor: "Quench dice roll off" });
        });
        assert.equal(calls.length, 0, "chat path does not call showForRoll itself (Dice So Nice hooks the ChatMessage)");
      } finally {
        if (prev === undefined) delete game.dice3d; else game.dice3d = prev;
      }
    });
  });
}
