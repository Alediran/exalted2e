// tests/quench/live/clinch.mjs
import { assertTestWorld, getTestScene }       from "../_helpers/world.mjs";
import { sweep }                               from "../_helpers/cleanup.mjs";
import { createTempCharacter }                 from "../_helpers/actors.mjs";
import { createTempWeapon }                    from "../_helpers/weapons.mjs";
import { placeToken }                          from "../_helpers/scenes.mjs";
import { startTempCombat, advanceToActor }     from "../_helpers/combat.mjs";
import { stubAttackDialog }                    from "../_helpers/dialogs.mjs";
import { stubRollSuccesses }                   from "../_helpers/rolls.mjs";
import { waitFor }                             from "../_helpers/wait.mjs";

const live = () => game.exalted2e.live;
const logEntries = type => live().log.entries().filter(e => e.type === type);
const closeLog = () => foundry.applications.instances.get("ex2e-live-log")?.close();
const clinchCards = () => Array.from(game.messages.values()).filter(m => String(m.content ?? "").includes("ex2e-clinch-established-card"));

async function withEphemeral(fn) {
  const prevE = game.settings.get("exalted2e", "ephemeralUi");
  const prevA = game.settings.get("exalted2e", "autoApplyDamage");
  await game.settings.set("exalted2e", "ephemeralUi", true);
  await game.settings.set("exalted2e", "autoApplyDamage", false);
  try { live().setAttackReady(true); return await fn(); }
  finally {
    live().setAttackReady(true);
    await closeLog();
    await game.settings.set("exalted2e", "ephemeralUi", prevE);
    await game.settings.set("exalted2e", "autoApplyDamage", prevA);
  }
}

const dlg = () => ({ stunt: 0, advancesMotivation: false, rewardKind: "motes", moteType: "peripheral", firstExcDice: 0, secondExcSucc: 0, charmIds: [] });

/** A high-accuracy attacker with a Clinch-mode weapon hits a Dex 1 defender. Returns the rollAttack result. */
async function clinchAttack(name) {
  const attacker = await createTempCharacter({ name: `${name}Atk`, str: 5, dex: 5 });
  const defender = await createTempCharacter({ name: `${name}Def`, dex: 1, sta: 1 });
  await attacker.update({ "system.essence.value": 5, "system.abilities.melee.value": 5, "system.abilities.martialArts.value": 3 });
  await defender.update({ "system.essence.value": 5 });
  const sc = getTestScene();
  await placeToken(attacker, sc, { x: 0, y: 0 });
  await placeToken(defender, sc, { x: 100, y: 0 });
  const weapon = await createTempWeapon(attacker, { name: "Quench Clinch Grip", accuracy: 5, damage: 5, tags: ["Clinch"] });
  const combat = await startTempCombat([attacker, defender], { jbStubsByActorId: { [attacker.id]: 5, [defender.id]: 0 } });
  await advanceToActor(combat, attacker);
  stubRollSuccesses([10], { fallback: 3 });
  await stubAttackDialog([dlg()]);
  const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
  return ExaltedRoll.rollAttack(attacker, weapon.id, { modeIndex: 0, explicitTargetActor: defender });
}

export function registerLiveClinch(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Live attack flow: Clinch", () => {
    before(assertTestWorld);
    afterEach(async () => {
      live().resetForTests?.();
      live().setAttackReady(true);
      await closeLog();
      await waitFor(() => document.querySelectorAll(".ex2e-live-prompt").length === 0).catch(() => {});
      await sweep();
    });

    // Fails if: a Clinch-mode attack still falls back to the attack card, or the defense prompt does not appear.
    it("[LIVE-CLINCH-01] a Clinch-mode attack runs ephemeral with no attack card", async function () {
      await withEphemeral(async () => {
        const cardsBefore = new Set(Array.from(game.messages.values()).filter(m => m.flags?.exalted2e?.attack).map(m => m.id));
        const out = await clinchAttack("LiveK1");
        assert.equal(out?.ephemeral, true, "rollAttack returns the ephemeral handle");
        await waitFor(() => !!document.querySelector(".ex2e-live-prompt [data-choice='dodge']"));
        assert.ok(logEntries("attack.rolled").length >= 1, "the ephemeral flow started");
        const newCards = Array.from(game.messages.values()).filter(m => m.flags?.exalted2e?.attack && !cardsBefore.has(m.id));
        assert.equal(newCards.length, 0, "this attack posted no attack card");
      });
    });

    // Fails if: the clinch control result is posted as a chat card in ephemeral mode, or no log entry is written when the hit beats the DV.
    it("[LIVE-CLINCH-02] a hit that beats the DV logs the clinch control roll and posts no clinch card", async function () {
      await withEphemeral(async () => {
        const cardsBefore = clinchCards().length;
        await clinchAttack("LiveK2");
        await waitFor(() => logEntries("attack.clinchControl").length >= 1);
        const entry = logEntries("attack.clinchControl")[0];
        assert.ok(entry, "a clinch control entry is in the session log");
        assert.equal(entry.lines.length, 2, "it shows both success counts");
        assert.equal(clinchCards().length, cardsBefore, "no clinch card was posted");
      });
    });
  });
}
