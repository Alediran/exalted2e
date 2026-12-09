// tests/quench/live/post-soak.mjs
import { assertTestWorld, getTestScene }       from "../_helpers/world.mjs";
import { sweep }                               from "../_helpers/cleanup.mjs";
import { createTempCharacter }                 from "../_helpers/actors.mjs";
import { createTempWeapon }                    from "../_helpers/weapons.mjs";
import { createTempCharm }                     from "../_helpers/charms.mjs";
import { placeToken }                          from "../_helpers/scenes.mjs";
import { startTempCombat, advanceToActor }     from "../_helpers/combat.mjs";
import { stubAttackDialog }                    from "../_helpers/dialogs.mjs";
import { stubRollSuccesses }                   from "../_helpers/rolls.mjs";
import { waitFor }                             from "../_helpers/wait.mjs";

const live = () => game.exalted2e.live;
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

const promptButton = choice => document.querySelector(`.ex2e-live-prompt [data-choice='${choice}']`);
async function answerCurrent(choice) {
  const btn = await waitFor(() => promptButton(choice));
  btn.click();
}

const dlg = () => ({ stunt: 0, advancesMotivation: false, rewardKind: "motes", moteType: "peripheral", firstExcDice: 0, secondExcSucc: 0, charmIds: [] });

/** The attacker hits a defender who has a permanent post-soak mote charm and takes the hit. */
async function setupAndTakeHit(name) {
  const attacker = await createTempCharacter({ name: `${name}Atk`, str: 5, dex: 5 });
  const defender = await createTempCharacter({ name: `${name}Def`, dex: 1, sta: 1 });
  await attacker.update({ "system.essence.value": 5, "system.abilities.melee.value": 5 });
  await defender.update({
    "system.essence.value": 5,
    "system.motes.peripheral.value": 6,
    "system.motes.personal.value": 0,
  });
  await createTempCharm(defender, { name: `${name} Mote Guard`, charmType: "permanent", duration: "permanent", postSoakDamageReductionPerMote: 1 });
  const sc = getTestScene();
  await placeToken(attacker, sc, { x: 0, y: 0 });
  await placeToken(defender, sc, { x: 100, y: 0 });
  const weapon = await createTempWeapon(attacker, { accuracy: 5, damage: 20 });
  const combat = await startTempCombat([attacker, defender], { jbStubsByActorId: { [attacker.id]: 5, [defender.id]: 0 } });
  await advanceToActor(combat, attacker);

  stubRollSuccesses([10], { fallback: 3 });
  await stubAttackDialog([dlg(), dlg()]);
  const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
  await ExaltedRoll.rollAttack(attacker, weapon.id, { modeIndex: 0, explicitTargetActor: defender });
  await answerCurrent("hit");
  return { attacker, defender };
}

/** Replace the mote dialog with a fixed answer. Returns the call count and a restore function. */
function stubMoteDialog(answer) {
  const DialogV2 = foundry.applications.api.DialogV2;
  const original = DialogV2.wait;
  const state = { calls: 0 };
  DialogV2.wait = async () => { state.calls++; return answer; };
  return { state, restore: () => { DialogV2.wait = original; } };
}

export function registerLivePostSoak(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Live attack flow: post-soak mote spend", () => {
    before(assertTestWorld);
    afterEach(async () => {
      live().resetForTests?.();
      live().setAttackReady(true);
      await closeLog();
      await waitFor(() => document.querySelectorAll(".ex2e-live-prompt").length === 0).catch(() => {});
      await sweep();
    });

    // Fails if: the defender is not asked before the damage prompt, or the motes are not spent where the defender chose.
    it("[LIVE-POSTSOAK-01] a defender with a per-mote charm is asked first, and Spend takes the motes", async function () {
      const stub = stubMoteDialog(2);
      try {
        await withEphemeral(async () => {
          const { defender } = await setupAndTakeHit("LivePS1");
          await waitFor(() => !!promptButton("spend"));
          assert.ok(promptButton("pass"), "Pass is offered");
          assert.notOk(promptButton("roll"), "damage is not offered before the defender answers");
          promptButton("spend").click();
          await waitFor(() => !!promptButton("roll"));
          assert.equal(stub.state.calls, 1, "the mote dialog opened once");
          assert.equal(defender.system.motes.peripheral.value, 4, "two peripheral motes were spent");
        });
      } finally { stub.restore(); }
    });

    // Fails if: Pass still opens the dialog or spends motes.
    it("[LIVE-POSTSOAK-02] Pass spends nothing and goes on to the damage prompt", async function () {
      const stub = stubMoteDialog(2);
      try {
        await withEphemeral(async () => {
          const { defender } = await setupAndTakeHit("LivePS2");
          await answerCurrent("pass");
          await waitFor(() => !!promptButton("roll"));
          assert.equal(stub.state.calls, 0, "no dialog");
          assert.equal(defender.system.motes.peripheral.value, 6, "no motes spent");
        });
      } finally { stub.restore(); }
    });
  });
}
