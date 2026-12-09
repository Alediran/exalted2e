// tests/quench/live/counterattack.mjs
import { assertTestWorld, getTestScene }       from "../_helpers/world.mjs";
import { sweep }                               from "../_helpers/cleanup.mjs";
import { createTempCharacter }                 from "../_helpers/actors.mjs";
import { createTempWeapon }                    from "../_helpers/weapons.mjs";
import { createTempCharm }                     from "../_helpers/charms.mjs";
import { placeToken }                          from "../_helpers/scenes.mjs";
import { startTempCombat, advanceToActor }     from "../_helpers/combat.mjs";
import { stubAttackDialog, stubStep2Defense, stubCounterattack } from "../_helpers/dialogs.mjs";
import { stubRollSuccesses }                   from "../_helpers/rolls.mjs";
import { waitFor }                             from "../_helpers/wait.mjs";

const live = () => game.exalted2e.live;
const logEntries = type => live().log.entries().filter(e => e.type === type);
const closeLog = () => foundry.applications.instances.get("ex2e-live-log")?.close();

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

async function answerCurrent(choice) {
  const btn = await waitFor(() => document.querySelector(`.ex2e-live-prompt [data-choice='${choice}']`));
  btn.click();
}

const dlg = () => ({ stunt: 0, advancesMotivation: false, rewardKind: "motes", moteType: "peripheral", firstExcDice: 0, secondExcSucc: 0, charmIds: [] });
const step2 = () => ({ charmIds: [], firstExcDice: 0, secondExcSucc: 0, moteType: "peripheral" });

/** The attacker hits (10 successes) a defender who owns a free Counterattack charm and an equipped weapon, and the defender dodges. */
async function setupAndDodge(name) {
  const attacker = await createTempCharacter({ name: `${name}Atk`, str: 5, dex: 5 });
  const defender = await createTempCharacter({ name: `${name}Def`, dex: 1, sta: 1 });
  await attacker.update({ "system.essence.value": 5, "system.abilities.melee.value": 5 });
  await defender.update({ "system.essence.value": 5, "system.abilities.melee.value": 5 });
  const sc = getTestScene();
  await placeToken(attacker, sc, { x: 0, y: 0 });
  await placeToken(defender, sc, { x: 100, y: 0 });
  const weapon = await createTempWeapon(attacker, { accuracy: 5, damage: 20 });
  const defWeapon = await createTempWeapon(defender, { name: "Quench Counter Blade", accuracy: 5, damage: 5 });
  const charm = await createTempCharm(defender, { name: `${name} Counter`, keywords: ["Counterattack"], charmType: "reflexive", cost: { formula: "—" } });
  const combat = await startTempCombat([attacker, defender], { jbStubsByActorId: { [attacker.id]: 5, [defender.id]: 0 } });
  await advanceToActor(combat, attacker);

  stubRollSuccesses([10], { fallback: 3 });
  await stubAttackDialog([dlg(), dlg()]);
  await stubStep2Defense([step2()]);
  const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
  const out = await ExaltedRoll.rollAttack(attacker, weapon.id, { modeIndex: 0, explicitTargetActor: defender });
  await answerCurrent("dodge");
  return { attacker, defender, charm, defWeapon, out };
}

export function registerLiveCounterattack(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Live attack flow: Counterattack", () => {
    before(assertTestWorld);
    afterEach(async () => {
      live().resetForTests?.();
      live().setAttackReady(true);
      await closeLog();
      await waitFor(() => document.querySelectorAll(".ex2e-live-prompt").length === 0).catch(() => {});
      await sweep();
    });

    // Fails if: the Counterattack prompt does not appear after the defense, or the defense result is shown before it is answered.
    it("[LIVE-COUNTER-01] a hit on a defender with a Counterattack charm asks the defender after the defense", async function () {
      await withEphemeral(async () => {
        const { out } = await setupAndDodge("LiveC1");
        assert.equal(out?.ephemeral, true, "rollAttack returns the ephemeral handle");
        await waitFor(() => !!document.querySelector(".ex2e-live-prompt [data-choice='counter']"));
        assert.ok(document.querySelector(".ex2e-live-prompt [data-choice='pass']"), "Pass is offered");
        assert.equal(logEntries("attack.defense").length, 0, "the defense result waits for Step 9");
      });
    });

    // Fails if: Pass does not end Step 9, so the flow never reaches the damage prompt, or Pass fires a counterattack.
    it("[LIVE-COUNTER-02] Pass continues to the damage prompt", async function () {
      await withEphemeral(async () => {
        await setupAndDodge("LiveC2");
        await answerCurrent("pass");
        await waitFor(() => !!document.querySelector(".ex2e-live-prompt [data-choice='roll']"));
        assert.equal(logEntries("attack.defense").length, 1, "the defense result is shown after Pass");
        assert.equal(logEntries("attack.rolled").length, 1, "no counterattack was fired");
      });
    });

    // Fails if: Counter starts no second attack flow, the charm is not paid for, or the original flow stops before the defense result.
    it("[LIVE-COUNTER-03] Counter fires a second attack flow and the original flow carries on", async function () {
      await withEphemeral(async () => {
        const { charm, defWeapon } = await setupAndDodge("LiveC3");
        await stubCounterattack([{ charmId: charm.id, weaponId: defWeapon.id, modeIndex: 0 }]);
        await answerCurrent("counter");
        await waitFor(() => logEntries("attack.rolled").length >= 2);
        assert.equal(logEntries("attack.rolled").length, 2, "the counterattack posted its own attack.rolled entry");
        assert.ok(logEntries("charm.activated").some(e => e.title.includes(charm.name)), "the charm activation is logged");
        await waitFor(() => logEntries("attack.defense").length >= 1);
        assert.ok(logEntries("attack.defense").length >= 1, "the original flow reached its defense result");
      });
    });
  });
}
