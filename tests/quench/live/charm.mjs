// tests/quench/live/charm.mjs
import { assertTestWorld }       from "../_helpers/world.mjs";
import { sweep }                 from "../_helpers/cleanup.mjs";
import { createTempCharacter }   from "../_helpers/actors.mjs";
import { createTempCharm }       from "../_helpers/charms.mjs";

const live = () => game.exalted2e.live;

async function withSetting(value, fn) {
  const prev = game.settings.get("exalted2e", "ephemeralUi");
  await game.settings.set("exalted2e", "ephemeralUi", value);
  try { return await fn(); }
  finally { await game.settings.set("exalted2e", "ephemeralUi", prev); }
}

async function readyActor(name) {
  const actor = await createTempCharacter({ name });
  await actor.update({
    "system.essence.value": 5,
    "system.motes.peripheral.value": 30, "system.motes.peripheral.max": 30,
    "system.willpower.value": 5,         "system.willpower.max":         5,
  });
  return actor;
}

export function registerLiveCharm(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Live charm activation", () => {
    before(() => assertTestWorld());
    afterEach(async () => { live().resetForTests?.(); await sweep(); });

    // Fails if: with the setting on, activation posts a ChatMessage, or stops spending motes.
    it("[LIVE-CHARM-01] setting on: activateCharm spends motes, posts no ChatMessage, logs charm.activated", async function () {
      const actor = await readyActor("LiveCharmer");
      const charm = await createTempCharm(actor, { name: "Quench Live Charm", cost: { formula: "5m" }, duration: "instant" });
      await withSetting(true, async () => {
        const before = game.messages.size;
        const ok = await charm.activateCharm({ skipXpConfirm: true });
        assert.equal(ok, true, "activation succeeded");
        assert.equal(actor.system.motes.peripheral.value, 25, "5 motes spent");
        assert.equal(game.messages.size, before, "no ChatMessage created");
        const entry = live().log.entries().find(e => e.type === "charm.activated");
        assert.ok(entry, "log has the activation");
        assert.ok(entry.title.includes("Quench Live Charm"), "title names the charm");
        assert.ok(entry.lines.some(l => l.includes("5m")), "cost line shows 5m");
      });
    });

    // Fails if: with the setting off, the activation card (and its Reverse flag) stops being posted.
    it("[LIVE-CHARM-02] setting off: activateCharm still posts the card with the activation flag", async function () {
      const actor = await readyActor("LiveCharmerOff");
      const charm = await createTempCharm(actor, { name: "Quench Chat Charm", cost: { formula: "2m" }, duration: "instant" });
      await withSetting(false, async () => {
        await charm.activateCharm({ skipXpConfirm: true });
        const card = Array.from(game.messages.values())
          .find(m => m.flags?.exalted2e?.charmActivation?.charmId === charm.id);
        assert.ok(card, "activation card present");
      });
    });

    // Fails if: posting an item to chat on purpose (no activation) goes ephemeral.
    it("[LIVE-CHARM-03] setting on: sendToChat without activation still posts a chat card", async function () {
      const actor = await readyActor("LiveCharmerPost");
      const charm = await createTempCharm(actor, { name: "Quench Post Charm", duration: "instant" });
      await withSetting(true, async () => {
        const before = game.messages.size;
        await charm.sendToChat();
        assert.equal(game.messages.size, before + 1, "one ChatMessage created");
      });
    });
  });
}
