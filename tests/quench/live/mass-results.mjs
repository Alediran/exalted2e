// tests/quench/live/mass-results.mjs
// Ephemeral UI Phase 10, Batch C: unit action result cards.
import { assertTestWorld } from "../_helpers/world.mjs";
import { sweep }           from "../_helpers/cleanup.mjs";

const live = () => game.exalted2e.live;

async function withSetting(value, fn) {
  const prev = game.settings.get("exalted2e", "ephemeralUi");
  await game.settings.set("exalted2e", "ephemeralUi", value);
  try { return await fn(); }
  finally { await game.settings.set("exalted2e", "ephemeralUi", prev); }
}

const messageIds = () => new Set(game.messages.contents.map(m => m.id));
const addedSince = before => game.messages.contents.filter(m => !before.has(m.id));
const logged = type => live().log.entries().filter(e => e.type === type);

async function makeUnit(name) {
  return Actor.create({
    name,
    type: "unit",
    system: { formation: "unordered", drill: 2, endurance: 3, morale: 3, magnitude: { value: 3, max: 5 }, health: { value: 0, max: 10 } },
  });
}

export function registerLiveMassResults(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Live mass combat result cards", () => {
    before(() => assertTestWorld());
    afterEach(async () => { live().resetForTests?.(); await sweep(); });

    // Fails if: with the setting on, a unit action still posts a ChatMessage, or nothing is logged.
    it("[LIVE-MASS-01] setting on: a unit action logs a declaration and posts no ChatMessage", async function () {
      const { performSignalUnits } = await import("../../../module/rolls/unit-action-roll.mjs");
      const unit = await makeUnit("Q-MASS-01");
      try {
        await withSetting(true, async () => {
          const before = messageIds();
          const state = await performSignalUnits(unit);
          assert.equal(state.actionKey, "signal", "state is still returned");
          assert.equal(addedSince(before).length, 0, "no new ChatMessage");
          const entry = logged("declaration.unitAction").find(e => e.lines.includes("Q-MASS-01"));
          assert.ok(entry, "log has the unit action");
        });
      } finally { await unit.delete(); }
    });

    // Fails if: with the setting off, the unit action card stops posting to chat.
    it("[LIVE-MASS-02] setting off: a unit action still posts the chat card", async function () {
      const { performSignalUnits } = await import("../../../module/rolls/unit-action-roll.mjs");
      const unit = await makeUnit("Q-MASS-02");
      try {
        await withSetting(false, async () => {
          const before = messageIds();
          await performSignalUnits(unit);
          assert.equal(addedSince(before).length, 1, "one new ChatMessage");
          assert.equal(logged("declaration.unitAction").length, 0, "nothing logged");
        });
      } finally { await unit.delete(); }
    });
  });
}
