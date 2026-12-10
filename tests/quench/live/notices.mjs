// tests/quench/live/notices.mjs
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

export function registerLiveNotices(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Live notice cards", () => {
    before(() => assertTestWorld());
    afterEach(async () => { live().resetForTests?.(); await sweep(); });

    // Fails if: with the setting on, a notice still posts a ChatMessage or logs nothing.
    it("[LIVE-NOTICE-01] setting on: circleRestComplete logs a notice event and posts no ChatMessage", async function () {
      const { postNotice } = await import("../../../module/helpers/notice-cards.mjs");
      await withSetting(true, async () => {
        const before = messageIds();
        const out = await postNotice("circleRestComplete");
        assert.equal(out, null, "no ChatMessage returned");
        const added = game.messages.contents.filter(m => !before.has(m.id));
        assert.equal(added.length, 0, "no new ChatMessage");
        const entry = live().log.entries().find(e => e.type === "notice.circleRestComplete");
        assert.ok(entry, "log has the notice");
        assert.equal(entry.title, game.i18n.localize("EX2E.NoticeCircle"));
      });
    });

    // Fails if: with the setting off, the notice stops posting its chat card.
    it("[LIVE-NOTICE-02] setting off: circleRestComplete still posts the chat card", async function () {
      const { postNotice } = await import("../../../module/helpers/notice-cards.mjs");
      await withSetting(false, async () => {
        const before = messageIds();
        const out = await postNotice("circleRestComplete");
        assert.ok(out, "a ChatMessage is returned");
        const added = game.messages.contents.filter(m => !before.has(m.id));
        assert.equal(added.length, 1, "one new ChatMessage");
        assert.equal(live().log.entries().filter(e => e.type === "notice.circleRestComplete").length, 0, "nothing logged");
      });
    });

    // Fails if: a GM-only notice (patternBite) is sent to players when the setting is on.
    it("[LIVE-NOTICE-03] setting on: a GM kind is sent to GMs only", async function () {
      const { postNotice } = await import("../../../module/helpers/notice-cards.mjs");
      const real = live().emit;
      const seen = [];
      live().emit = async fields => { seen.push(fields); return real(fields); };
      try {
        await withSetting(true, async () => {
          await postNotice("patternBite");
        });
      } finally {
        live().emit = real;
      }
      assert.equal(seen.length, 1, "one event emitted");
      assert.equal(seen[0].type, "notice.patternBite");
      const gmIds = game.users.filter(u => u.isGM).map(u => u.id);
      assert.ok(seen[0].audience.length > 0, "audience not empty");
      assert.ok(seen[0].audience.every(id => gmIds.includes(id)), "every audience user is a GM");
    });

    // Fails if: a kind with no text (0 hazard hits) posts or logs anything.
    it("[LIVE-NOTICE-04] setting on: a notice with no text emits nothing", async function () {
      const { postNotice } = await import("../../../module/helpers/notice-cards.mjs");
      await withSetting(true, async () => {
        const before = messageIds();
        const logged = live().log.entries().length;
        const out = await postNotice("hazardDamage", { actor: "X", hits: 0, traumaType: "lethal", hazard: "Y" });
        assert.equal(out, null);
        assert.equal(game.messages.contents.filter(m => !before.has(m.id)).length, 0, "no ChatMessage");
        assert.equal(live().log.entries().length, logged, "nothing logged");
      });
    });
  });
}
