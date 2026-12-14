// tests/quench/live/ui.mjs
import { assertTestWorld } from "../_helpers/world.mjs";
import { waitFor }         from "../_helpers/wait.mjs";

const live = () => game.exalted2e.live;
const $$ = sel => [...document.querySelectorAll(sel)];

async function withSetting(value, fn) {
  const prev = game.settings.get("exalted2e", "ephemeralUi");
  await game.settings.set("exalted2e", "ephemeralUi", value);
  try { return await fn(); }
  finally { await game.settings.set("exalted2e", "ephemeralUi", prev); }
}

const promptFields = (title, extra = {}) => ({
  family: "attack", type: "attack.declared", audience: [game.user.id],
  display: { title, lines: ["line one"] },
  prompt: { header: "Header", choices: [{ id: "a", label: "Alpha" }, { id: "b", label: "Beta" }] },
  ...extra,
});

export function registerLiveUi(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Live UI shell", () => {
    before(() => assertTestWorld());
    afterEach(async () => {
      live().resetForTests();
      await waitFor(() => $$(".ex2e-live-prompt").length === 0).catch(() => {});
      foundry.applications.instances.get("ex2e-live-log")?.close();
    });

    // Fails if: a plain event stops producing a toast, or the close button stops removing it.
    it("[LIVE-UI-01] a plain event shows a toast that can be dismissed", async function () {
      await withSetting(true, async () => {
        await live().emit({ family: "roll", type: "roll.done", audience: [game.user.id], display: { title: "Toast test", lines: ["3 successes"] } });
        await waitFor(() => $$("#ex2e-live-toasts .ex2e-live-toast").length === 1);
        const toast = document.querySelector("#ex2e-live-toasts .ex2e-live-toast");
        assert.include(toast.textContent, "Toast test");
        assert.include(toast.textContent, "3 successes");
        toast.querySelector(".ex2e-live-toast-close").click();
        await waitFor(() => $$("#ex2e-live-toasts .ex2e-live-toast").length === 0);
      });
    });

    // Fails if: a prompt does not open a modal with its choices, or choosing does not resolve ask().
    it("[LIVE-UI-02] a prompt opens a modal and a click resolves ask", async function () {
      await withSetting(true, async () => {
        const pending = live().ask(promptFields("Prompt test"));
        await waitFor(() => document.querySelector(".ex2e-live-prompt [data-choice='b']"));
        assert.equal($$(".ex2e-live-prompt button[data-choice]").length, 2);
        document.querySelector(".ex2e-live-prompt [data-choice='b']").click();
        const result = await pending;
        assert.equal(result.choice, "b");
        await waitFor(() => $$(".ex2e-live-prompt").length === 0);
      });
    });

    // Fails if: two prompts open at once, or the second never appears after the first is answered.
    it("[LIVE-UI-03] prompts queue one at a time", async function () {
      await withSetting(true, async () => {
        const p1 = live().ask(promptFields("First"));
        const p2 = live().ask(promptFields("Second"));
        await waitFor(() => $$(".ex2e-live-prompt").length === 1);
        assert.include(document.querySelector(".ex2e-live-prompt").textContent, "First");
        document.querySelector(".ex2e-live-prompt [data-choice='a']").click();
        await p1;
        await waitFor(() => document.querySelector(".ex2e-live-prompt")?.textContent.includes("Second"));
        assert.equal($$(".ex2e-live-prompt").length, 1);
        document.querySelector(".ex2e-live-prompt [data-choice='a']").click();
        await p2;
      });
    });

    // Fails if: the window close button can dismiss a prompt without an answer.
    it("[LIVE-UI-04] the prompt window cannot be closed without choosing", async function () {
      await withSetting(true, async () => {
        const pending = live().ask(promptFields("Sticky"));
        await waitFor(() => document.querySelector(".ex2e-live-prompt"));
        await foundry.applications.instances.get("ex2e-live-prompt").close();
        assert.equal($$(".ex2e-live-prompt").length, 1, "still open after close()");
        document.querySelector(".ex2e-live-prompt [data-choice='a']").click();
        await pending;
      });
    });

    // Fails if: the session log panel stops listing events, or lists them oldest first.
    it("[LIVE-UI-05] the session log lists events newest first", async function () {
      await withSetting(true, async () => {
        await live().emit({ type: "t1", audience: [game.user.id], display: { title: "Older" } });
        await live().emit({ type: "t2", audience: [game.user.id], display: { title: "Newer" } });
        await live().openLog();
        await waitFor(() => $$("#ex2e-live-log .ex2e-live-log-item").length === 2);
        const titles = $$("#ex2e-live-log .ex2e-live-log-item").map(li => li.textContent);
        assert.include(titles[0], "Newer");
        assert.include(titles[1], "Older");
      });
    });

    // Fails if: clicking a family pill stops narrowing the session log to that family's cards.
    it("[LIVE-UI-06] a family pill filters the session log cards", async function () {
      await withSetting(true, async () => {
        await live().emit({ family: "roll", type: "roll.done", audience: [game.user.id], display: { title: "A roll" } });
        await live().emit({ family: "attack", type: "attack.done", audience: [game.user.id], display: { title: "An attack" } });
        await live().openLog();
        await waitFor(() => $$("#ex2e-live-log .ex2e-live-log-card").length === 2);
        const pill = document.querySelector("#ex2e-live-log [data-action='setFilter'][data-family='roll']");
        assert.ok(pill, "a pill exists for the roll family");
        pill.click();
        await waitFor(() => $$("#ex2e-live-log .ex2e-live-log-card").length === 1);
        assert.include(document.querySelector("#ex2e-live-log .ex2e-live-log-card").textContent, "A roll");
        document.querySelector("#ex2e-live-log [data-action='setFilter'][data-family='all']").click();
        await waitFor(() => $$("#ex2e-live-log .ex2e-live-log-card").length === 2);
      });
    });

    // Fails if: Clear wipes the log without asking, or ignores a dismissed confirm.
    it("[LIVE-UI-07] Clear asks first and keeps the log when dismissed", async function () {
      await withSetting(true, async () => {
        const DialogV2 = foundry.applications.api.DialogV2;
        const original = DialogV2.confirm;
        let asked = 0;
        DialogV2.confirm = async () => { asked++; return false; };
        try {
          await live().emit({ family: "roll", type: "roll.done", audience: [game.user.id], display: { title: "Keep me" } });
          await live().openLog();
          await waitFor(() => $$("#ex2e-live-log .ex2e-live-log-card").length === 1);
          document.querySelector("#ex2e-live-log [data-action='clearLog']").click();
          await waitFor(() => asked === 1);
          await new Promise(r => setTimeout(r, 100));
          assert.equal($$("#ex2e-live-log .ex2e-live-log-card").length, 1, "entry survives a dismissed confirm");
        } finally {
          DialogV2.confirm = original;
        }
      });
    });
  });
}
