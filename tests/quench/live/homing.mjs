// tests/quench/live/homing.mjs
import { assertTestWorld, getTestScene }       from "../_helpers/world.mjs";
import { sweep }                               from "../_helpers/cleanup.mjs";
import { createTempCharacter }                 from "../_helpers/actors.mjs";
import { createTempWeapon }                    from "../_helpers/weapons.mjs";
import { createTempCharm }                     from "../_helpers/charms.mjs";
import { placeToken }                          from "../_helpers/scenes.mjs";
import { startTempCombat, advanceToActor }     from "../_helpers/combat.mjs";
import { stubAttackDialog, stubStep2Defense }  from "../_helpers/dialogs.mjs";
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

export function registerLiveHoming(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Live attack flow: Homing re-attack", () => {
    before(assertTestWorld);
    afterEach(async () => {
      live().resetForTests?.();
      live().setAttackReady(true);
      await closeLog();
      await waitFor(() => document.querySelectorAll(".ex2e-live-prompt").length === 0).catch(() => {});
      await sweep();
    });

    // Fails if: a missed homing attack falls back to the card, shows no button in the log, the button starts no second flow,
    // the button stays after one use, or the re-attack offers homing again.
    it("[LIVE-HOMING-01] a missed homing attack: the log button starts a second flow, once", async function () {
      await withEphemeral(async () => {
        const attacker = await createTempCharacter({ name: "LiveHAtk", str: 5, dex: 5 });
        const defender = await createTempCharacter({ name: "LiveHDef", dex: 5, sta: 1 });
        await attacker.update({ "system.essence.value": 5, "system.abilities.melee.value": 5 });
        await defender.update({ "system.essence.value": 5, "system.abilities.dodge.value": 4 });
        const sc = getTestScene();
        await placeToken(attacker, sc, { x: 0, y: 0 });
        await placeToken(defender, sc, { x: 100, y: 0 });
        const weapon = await createTempWeapon(attacker, { accuracy: 5, damage: 20 });
        const charm = await createTempCharm(attacker, { name: "Quench Homing", homingAttack: true, charmType: "supplemental", cost: { formula: "—" } });
        const combat = await startTempCombat([attacker, defender], { jbStubsByActorId: { [attacker.id]: 5, [defender.id]: 0 } });
        await advanceToActor(combat, attacker);

        // A stubbed zero-success roll is a sure miss against a defender with a high Dodge DV.
        stubRollSuccesses([], { fallback: 0 });
        const dlg = () => ({ stunt: 0, advancesMotivation: false, rewardKind: "motes", moteType: "peripheral", firstExcDice: 0, secondExcSucc: 0, charmIds: [charm.id] });
        await stubAttackDialog([dlg(), dlg()]);
        const step2 = () => ({ charmIds: [], firstExcDice: 0, secondExcSucc: 0, moteType: "peripheral" });
        await stubStep2Defense([step2(), step2()]);

        const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
        const out = await ExaltedRoll.rollAttack(attacker, weapon.id, { modeIndex: 0, explicitTargetActor: defender });
        assert.equal(out?.ephemeral, true, "the homing attack runs as an ephemeral flow");

        await answerCurrent("dodge");
        await waitFor(() => logEntries("attack.defense").length === 1);
        const miss = logEntries("attack.defense")[0];
        assert.ok(miss.homing, "the miss entry carries homing data");
        assert.equal(miss.homing.attackerId, attacker.id);

        live().openLog();
        const btn = await waitFor(() => document.querySelector(`.ex2e-live-log-homing[data-event-id='${miss.id}']`));
        btn.click();

        await waitFor(() => logEntries("attack.rolled").length === 2);
        assert.equal(logEntries("attack.rolled").length, 2, "a second attack flow started");
        await waitFor(() => live().homingUsed.isUndone(miss.id));
        await waitFor(() => !document.querySelector(`.ex2e-live-log-homing[data-event-id='${miss.id}']`));
        assert.equal(document.querySelector(`.ex2e-live-log-homing[data-event-id='${miss.id}']`), null, "the button is gone after one use");

        await answerCurrent("dodge");          // the re-attack's defense prompt
        await waitFor(() => logEntries("attack.defense").length === 2);
        const second = logEntries("attack.defense")[0];
        assert.equal(second.homing, null, "the re-attack does not offer homing again");
      });
    });
  });
}
