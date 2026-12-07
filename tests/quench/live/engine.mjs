// tests/quench/live/engine.mjs
import { assertTestWorld } from "../_helpers/world.mjs";
import { waitFor }         from "../_helpers/wait.mjs";

const live = () => game.exalted2e.live;

async function withSetting(value, fn) {
  const prev = game.settings.get("exalted2e", "ephemeralUi");
  await game.settings.set("exalted2e", "ephemeralUi", value);
  try { return await fn(); }
  finally { await game.settings.set("exalted2e", "ephemeralUi", prev); }
}

export function registerLiveEngine(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Live engine", () => {
    before(() => assertTestWorld());
    afterEach(() => { live().resetForTests?.(); });

    // Fails if: the setting is missing, world-scoped wrongly, or defaults on.
    it("[LIVE-ENGINE-01] ephemeralUi is a world setting that defaults to off", function () {
      const def = game.settings.settings.get("exalted2e.ephemeralUi");
      assert.ok(def, "setting registered");
      assert.equal(def.scope, "world");
      assert.equal(def.default, false);
    });

    // Fails if: system.json loses "socket": true, so events never reach other clients.
    it("[LIVE-ENGINE-02] the system socket flag is on", function () {
      assert.equal(game.system.socket, true);
    });

    // Fails if: emit stops running the legacy chat-card code while the setting is off.
    it("[LIVE-ENGINE-03] emit runs the legacy callback when the setting is off", async function () {
      await withSetting(false, async () => {
        let calls = 0;
        const out = await live().emit({ type: "t", audience: [game.user.id] }, { legacy: () => { calls++; } });
        assert.equal(out, null);
        assert.equal(calls, 1);
      });
    });

    // Fails if: emit posts a ChatMessage while the setting is on.
    it("[LIVE-ENGINE-04] emit creates no chat message when the setting is on", async function () {
      await withSetting(true, async () => {
        const before = game.messages.size;
        let legacyCalls = 0;
        const event = await live().emit(
          { family: "roll", type: "roll.done", audience: [game.user.id], display: { title: "Engine test" } },
          { legacy: () => { legacyCalls++; } });
        assert.ok(event?.id, "event returned");
        assert.equal(legacyCalls, 0, "legacy not called");
        assert.equal(game.messages.size, before, "no ChatMessage created");
      });
    });

    // Fails if: ask never reaches the audience or the local answer does not resolve it.
    it("[LIVE-ENGINE-05] ask resolves with the answer and cancelFlow cancels a prompt", async function () {
      await withSetting(true, async () => {
        const seen = [];
        const off = live().bus.on("attack.declared", e => seen.push(e));
        try {
          const prompt = { choices: [{ id: "a", label: "A" }, { id: "b", label: "B" }] };
          const base = { family: "attack", type: "attack.declared", audience: [game.user.id], display: { title: "Q" }, prompt };

          const p1 = live().ask(base);
          await waitFor(() => seen.length === 1);
          live().answerPrompt(seen[0].prompt.id, "b", game.user.id);
          const r1 = await p1;
          assert.equal(r1.choice, "b");
          assert.equal(r1.answeredBy, game.user.id);

          const p2 = live().ask({ ...base, flowId: "quench-flow" });
          await waitFor(() => seen.length === 2);
          live().cancelFlow("quench-flow");
          const r2 = await p2;
          assert.equal(r2.cancelled, true);
        } finally { off(); }
      });
    });
  });
}
