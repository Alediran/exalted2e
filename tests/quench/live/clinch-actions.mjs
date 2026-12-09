// tests/quench/live/clinch-actions.mjs
import { assertTestWorld, getTestScene }       from "../_helpers/world.mjs";
import { sweep }                               from "../_helpers/cleanup.mjs";
import { createTempCharacter }                 from "../_helpers/actors.mjs";
import { placeToken }                          from "../_helpers/scenes.mjs";
import { startTempCombat, advanceToActor }     from "../_helpers/combat.mjs";
import { waitFor }                             from "../_helpers/wait.mjs";

const live = () => game.exalted2e.live;
const logEntries = type => live().log.entries().filter(e => e.type === type);
const closeLog = () => foundry.applications.instances.get("ex2e-live-log")?.close();
const actionCards = () => Array.from(game.messages.values()).filter(m => String(m.content ?? "").includes("ex2e-clinch-action-card"));

async function withEphemeral(fn) {
  const prevE = game.settings.get("exalted2e", "ephemeralUi");
  await game.settings.set("exalted2e", "ephemeralUi", true);
  try { live().setAttackReady(true); return await fn(); }
  finally {
    live().setAttackReady(true);
    await closeLog();
    await game.settings.set("exalted2e", "ephemeralUi", prevE);
  }
}

/** Two combatants in a clinch: the attacker controls the defender. Returns { combat, ctrl, held, apply }. */
async function clinched(name) {
  const attacker = await createTempCharacter({ name: `${name}Atk`, str: 4, dex: 5 });
  const defender = await createTempCharacter({ name: `${name}Def`, dex: 1, sta: 3 });
  const sc = getTestScene();
  await placeToken(attacker, sc, { x: 0, y: 0 });
  await placeToken(defender, sc, { x: 100, y: 0 });
  const combat = await startTempCombat([attacker, defender], { jbStubsByActorId: { [attacker.id]: 5, [defender.id]: 0 } });
  await advanceToActor(combat, attacker);
  const ctrl = combat.combatants.find(c => c.actorId === attacker.id);
  const held = combat.combatants.find(c => c.actorId === defender.id);
  const { stampClinchState, applyClinchSubAction } = await import("../../../module/rolls/clinch.mjs");
  await stampClinchState(combat, ctrl, held, 2);
  return { combat, ctrl, held, apply: sub => applyClinchSubAction(combat, ctrl, sub) };
}

export function registerLiveClinchActions(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Live clinch sub-actions", () => {
    before(assertTestWorld);
    afterEach(async () => {
      live().resetForTests?.();
      live().setAttackReady(true);
      await closeLog();
      await sweep();
    });

    // Fails if: Hold posts a chat card in ephemeral mode, or writes no session log entry.
    it("[LIVE-CLINCHACT-01] Hold logs a clinch action and posts no card", async function () {
      await withEphemeral(async () => {
        const { apply } = await clinched("LiveCA1");
        const cardsBefore = actionCards().length;
        await apply("hold");
        await waitFor(() => logEntries("attack.clinchAction").length >= 1);
        assert.ok(logEntries("attack.clinchAction")[0].title, "the entry has a title");
        assert.equal(actionCards().length, cardsBefore, "no clinch action card was posted");
      });
    });

    // Fails if: Release posts a chat card in ephemeral mode, writes no log entry, or leaves the clinch flag on the controller.
    it("[LIVE-CLINCHACT-02] Release logs a clinch action, posts no card and ends the clinch", async function () {
      await withEphemeral(async () => {
        const { apply, ctrl } = await clinched("LiveCA2");
        const cardsBefore = actionCards().length;
        await apply("release");
        await waitFor(() => logEntries("attack.clinchAction").length >= 1);
        assert.equal(actionCards().length, cardsBefore, "no clinch action card was posted");
        await waitFor(() => !ctrl.flags?.exalted2e?.clinch);
      });
    });

    // Fails if: the card path changes when the ephemeral UI is off (no card posted, or a log entry written).
    it("[LIVE-CLINCHACT-03] with the ephemeral UI off, Hold still posts the card", async function () {
      const prevE = game.settings.get("exalted2e", "ephemeralUi");
      await game.settings.set("exalted2e", "ephemeralUi", false);
      try {
        const { apply } = await clinched("LiveCA3");
        const cardsBefore = actionCards().length;
        const logBefore = logEntries("attack.clinchAction").length;
        await apply("hold");
        await waitFor(() => actionCards().length === cardsBefore + 1);
        assert.equal(logEntries("attack.clinchAction").length, logBefore, "no log entry");
      } finally {
        await game.settings.set("exalted2e", "ephemeralUi", prevE);
      }
    });
  });
}
