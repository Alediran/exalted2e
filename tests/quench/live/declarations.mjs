// tests/quench/live/declarations.mjs
// Ephemeral UI Phase 10, Batch B: declaration and lifecycle cards without buttons.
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

const messageIds = () => new Set(game.messages.contents.map(m => m.id));
const addedSince = before => game.messages.contents.filter(m => !before.has(m.id));
const logged = type => live().log.entries().filter(e => e.type === type);

async function makeEclipse(name) {
  const eclipse = await createTempCharacter({ name });
  await eclipse.update({
    "system.exaltType":              "solar",
    "system.caste":                  "eclipse",
    "system.essence.value":          3,
    "system.motes.peripheral.value": 33,
    "system.motes.peripheral.max":   33,
    "system.willpower.value":        5,
    "system.willpower.max":          5,
  });
  return eclipse;
}

export function registerLiveDeclarations(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Live declaration cards", () => {
    before(() => assertTestWorld());
    afterEach(async () => { live().resetForTests?.(); await sweep(); });

    // Fails if: with the setting on, an action-declared card still posts a ChatMessage, or nothing is logged.
    it("[LIVE-DECL-01] setting on: the action-declared card logs a declaration and posts no ChatMessage", async function () {
      const { ActionQuickbar } = await import("../../../module/ui/action-quickbar.mjs");
      const actor = await createTempCharacter({ name: "Q-DECL-01" });
      await withSetting(true, async () => {
        const before = messageIds();
        await ActionQuickbar.prototype._postActionCard.call({}, actor, { label: "Quench Dash", speed: 4, dvPenalty: 2 });
        assert.equal(addedSince(before).length, 0, "no new ChatMessage");
        const entry = logged("declaration.action").find(e => e.title === "Quench Dash");
        assert.ok(entry, "log has the declaration");
      });
    });

    // Fails if: with the setting off, the action-declared card stops posting to chat.
    it("[LIVE-DECL-02] setting off: the action-declared card still posts to chat", async function () {
      const { ActionQuickbar } = await import("../../../module/ui/action-quickbar.mjs");
      const actor = await createTempCharacter({ name: "Q-DECL-02" });
      await withSetting(false, async () => {
        const before = messageIds();
        await ActionQuickbar.prototype._postActionCard.call({}, actor, { label: "Quench Dash", speed: 4, dvPenalty: 0 });
        const added = addedSince(before);
        assert.equal(added.length, 1, "one new ChatMessage");
        assert.include(added[0].content, "ex2e-action-card");
        assert.equal(logged("declaration.action").length, 0, "nothing logged");
      });
    });

    // Fails if: the oath card still posts a ChatMessage with the setting on.
    it("[LIVE-DECL-03] setting on: sanctifying an oath logs a declaration and posts no ChatMessage", async function () {
      const { sanctifyOathBinding } = await import("../../../module/helpers/oath.mjs");
      const eclipse = await makeEclipse("Q-DECL-03-Eclipse");
      const target = await createTempCharacter({ name: "Q-DECL-03-Target" });
      await withSetting(true, async () => {
        const before = messageIds();
        assert.isTrue(await sanctifyOathBinding(eclipse, [target], "never lie"));
        assert.equal(addedSince(before).filter(m => m.flags?.exalted2e?.oathBinding).length, 0, "no oath ChatMessage");
        const entry = logged("declaration.oathSanctified")[0];
        assert.ok(entry, "log has the oath");
        assert.include(entry.lines.join(" "), "never lie");
      });
    });

    // Fails if: the oath card loses its chat card or oathBinding flag with the setting off.
    it("[LIVE-DECL-04] setting off: sanctifying an oath still posts the card with the oathBinding flag", async function () {
      const { sanctifyOathBinding } = await import("../../../module/helpers/oath.mjs");
      const eclipse = await makeEclipse("Q-DECL-04-Eclipse");
      const target = await createTempCharacter({ name: "Q-DECL-04-Target" });
      await withSetting(false, async () => {
        const before = messageIds();
        assert.isTrue(await sanctifyOathBinding(eclipse, [target], "never lie"));
        const cards = addedSince(before).filter(m => m.flags?.exalted2e?.oathBinding);
        assert.equal(cards.length, 1, "one oath ChatMessage");
        assert.equal(logged("declaration.oathSanctified").length, 0, "nothing logged");
      });
    });
  });
}
