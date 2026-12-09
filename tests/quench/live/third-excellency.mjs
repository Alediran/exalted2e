// tests/quench/live/third-excellency.mjs
import { assertTestWorld, getTestScene }       from "../_helpers/world.mjs";
import { sweep }                               from "../_helpers/cleanup.mjs";
import { createTempCharacter }                 from "../_helpers/actors.mjs";
import { createTempWeapon }                    from "../_helpers/weapons.mjs";
import { createTempCharm }                     from "../_helpers/charms.mjs";
import { placeToken }                          from "../_helpers/scenes.mjs";
import { startTempCombat, advanceToActor }     from "../_helpers/combat.mjs";
import { stubStep2Defense }                    from "../_helpers/dialogs.mjs";
import { stubRollSuccesses }                   from "../_helpers/rolls.mjs";
import { waitFor }                             from "../_helpers/wait.mjs";

const live = () => game.exalted2e.live;
const findAttackDialog = () => document.querySelector(".attack-dialog");
const logHas = type => live().log.entries().some(e => e.type === type);

async function withEphemeral(fn) {
  const prevE = game.settings.get("exalted2e", "ephemeralUi");
  const prevA = game.settings.get("exalted2e", "autoApplyDamage");
  await game.settings.set("exalted2e", "ephemeralUi", true);
  await game.settings.set("exalted2e", "autoApplyDamage", false);
  try { live().setAttackReady(true); return await fn(); }
  finally {
    live().setAttackReady(true);
    await game.settings.set("exalted2e", "ephemeralUi", prevE);
    await game.settings.set("exalted2e", "autoApplyDamage", prevA);
  }
}

async function setup(name) {
  const attacker = await createTempCharacter({ name: `${name}Atk`, str: 5, dex: 5 });
  const defender = await createTempCharacter({ name: `${name}Def`, dex: 5, sta: 1 });
  await attacker.update({ "system.essence.value": 5, "system.abilities.melee.value": 5 });
  await defender.update({ "system.essence.value": 5, "system.abilities.dodge.value": 4 });
  const sc = getTestScene();
  await placeToken(attacker, sc, { x: 0, y: 0 });
  await placeToken(defender, sc, { x: 100, y: 0 });
  const weapon = await createTempWeapon(attacker, { accuracy: 5, damage: 20 });
  const combat = await startTempCombat([attacker, defender], { jbStubsByActorId: { [attacker.id]: 5, [defender.id]: 0 } });
  await advanceToActor(combat, attacker);
  return { attacker, defender, weapon };
}

async function attackThroughDialog(attacker, weapon, defender) {
  const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
  // A dialog from an earlier attack can still be closing on a slow runner: wait until it is gone,
  // or the click below would hit the old dialog and the new attack would wait forever.
  await waitFor(() => !findAttackDialog()).catch(() => {});
  const p = ExaltedRoll.rollAttack(attacker, weapon.id, { modeIndex: 0, explicitTargetActor: defender });
  let settled = false;
  p.then(() => { settled = true; }, () => { settled = true; });
  await waitFor(() => !!findAttackDialog());
  // Click until the dialog closes: a click before the dialog has bound its handlers is lost.
  await waitFor(() => {
    if (settled || !findAttackDialog()) return true;
    findAttackDialog().querySelector('button[data-action="confirmAttack"]')?.click();
    return false;
  }, { timeoutMs: 12000, intervalMs: 300 });
  return p;
}

/** Click the current prompt button, as a user would (the modal host records the claim that runs the step). */
async function answerCurrent(choice) {
  const btn = await waitFor(() => document.querySelector(`.ex2e-live-prompt [data-choice='${choice}']`));
  btn.click();
}

/**
 * Run one test step with a deadline. A hang then names the step and the live state
 * (log entry types, the open prompt) instead of a bare mocha timeout.
 */
async function stage(label, fn, ms = 15000) {
  let timer;
  const stuck = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const types = live().log.entries().map(e => e.type).join(",");
      const prompt = document.querySelector(".ex2e-live-prompt")?.textContent?.replace(/s+/g, " ").trim().slice(0, 200) ?? "none";
      reject(new Error(`stuck at "${label}" after ${ms}ms. log=[${types}] prompt=[${prompt}]`));
    }, ms);
  });
  try { return await Promise.race([Promise.resolve().then(fn), stuck]); }
  finally { clearTimeout(timer); }
}

/** Read the DV out of a defense log entry (its first line is the localized "vs DV" line). */
function dvFromEntry(entry) {
  const tpl = game.i18n.format("EX2E.LiveDefenseVs", { successes: "__S__", type: "dodge", dv: "__DV__" });
  const escaped = tpl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp("^" + escaped.replace("__S__", "\\d+").replace("__DV__", "(\\d+)") + "$");
  for (const line of entry.lines) { const m = re.exec(line); if (m) return Number(m[1]); }
  return null;
}

/** One dodged attack by a defender who owns a dodge Third Excellency. Returns the DV the defense shows. */
async function dodgedDv(name, choice) {
  const { attacker, defender, weapon } = await stage(`${name}: setup`, () => setup(name), 30000);
  await stage(`${name}: create charm`, () => createTempCharm(defender, { name: `${name} Third Dodge`, excellency: "third", ability: "dodge", charmType: "supplemental", cost: { formula: "—" } }));
  stubRollSuccesses([1]);
  await stage(`${name}: stub defense dialog`, () => stubStep2Defense([{ charmIds: [], firstExcDice: 0, secondExcSucc: 0, moteType: "peripheral" }]));
  await stage(`${name}: attack`, () => attackThroughDialog(attacker, weapon, defender));
  await stage(`${name}: answer dodge`, () => answerCurrent("dodge"));
  await stage(`${name}: answer ${choice} (Step 5 prompt)`, () => answerCurrent(choice));
  await stage(`${name}: defense entry`, () => waitFor(() => logHas("attack.defense")));
  return dvFromEntry(live().log.entries().find(e => e.type === "attack.defense"));
}

export function registerLiveThirdExcellency(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Live attack flow: Third Excellency", () => {
    before(assertTestWorld);
    afterEach(async () => {
      live().resetForTests?.();
      live().setAttackReady(true);
      await waitFor(() => document.querySelectorAll(".ex2e-live-prompt").length === 0).catch(() => {});
      await sweep();
    });

    // Fails if: an attacker with a Third Excellency still falls back to the card, or Pass does not carry on to the defense result.
    it("[LIVE-THIRD-01] attacker with a Third Excellency: Pass runs the flow with no attack card", async function () {
      await withEphemeral(async () => {
        const { attacker, defender, weapon } = await setup("LiveT1");
        await createTempCharm(attacker, { name: "Quench Third Atk", excellency: "third", ability: "melee", charmType: "supplemental", cost: { formula: "—" } });
        stubRollSuccesses([2]);
        const cardsBefore = new Set(Array.from(game.messages.values()).filter(m => m.flags?.exalted2e?.attack).map(m => m.id));
        const out = await attackThroughDialog(attacker, weapon, defender);
        assert.equal(out?.ephemeral, true, "rollAttack returns the ephemeral handle");

        await answerCurrent("pass");           // Step 4 prompt (Reroll or Pass): it comes before the defense
        await answerCurrent("hit");            // defense prompt
        await waitFor(() => logHas("attack.defense"));
        assert.ok(logHas("attack.defense"), "the defense entry exists after Pass");
        const newCards = Array.from(game.messages.values()).filter(m => m.flags?.exalted2e?.attack && !cardsBefore.has(m.id));
        assert.equal(newCards.length, 0, "this attack posted no attack card");
      });
    });

    // Fails if: Bump does not raise the DV by half the Dodge ability (4 dots gives 2), or the Pass path changes the DV.
    it("[LIVE-THIRD-02] defender with a Dodge Third Excellency: Bump raises the DV by half Dodge", async function () {
      this.timeout(60000);   // slow CI: this test runs two full flows
      await withEphemeral(async () => {
        const passDv = await dodgedDv("LiveT2a", "pass");
        live().resetForTests();
        await waitFor(() => document.querySelectorAll(".ex2e-live-prompt").length === 0).catch(() => {});
        await sweep();
        const bumpDv = await dodgedDv("LiveT2b", "bump");
        assert.ok(passDv !== null && bumpDv !== null, "both defense entries show a DV");
        assert.equal(bumpDv, passDv + 2, "Bump adds floor(4 / 2) to the DV");
      });
    });

    // Fails if: undoing the Bump while the damage prompt is open leaves the flow on the damage prompt,
    // does not ask the Third Excellency again, or does not refund the defender's motes.
    it("[LIVE-THIRD-03] undoing a Bump at the damage prompt rewinds to the Third Excellency prompt and refunds", async function () {
      this.timeout(60000);   // slow CI: a long chain of prompts
      await withEphemeral(async () => {
        const { attacker, defender, weapon } = await setup("LiveT3");
        await defender.update({ "system.motes.peripheral.value": 30, "system.motes.peripheral.max": 30 });
        await createTempCharm(defender, { name: "LiveT3 Third Dodge", excellency: "third", ability: "dodge", charmType: "supplemental", cost: { formula: "2m" } });
        stubRollSuccesses([10], { fallback: 3 });
        await stubStep2Defense([{ charmIds: [], firstExcDice: 0, secondExcSucc: 0, moteType: "peripheral" }]);
        const motesBefore = defender.system.motes.peripheral.value;
        await stage("T3: attack", () => attackThroughDialog(attacker, weapon, defender));
        await stage("T3: answer dodge", () => answerCurrent("dodge"));
        await stage("T3: answer bump (spends 2 motes)", () => answerCurrent("bump"));
        await stage("T3: damage prompt open", () => waitFor(() => !!document.querySelector(".ex2e-live-prompt [data-choice='roll']")));
        assert.equal(defender.system.motes.peripheral.value, motesBefore - 2, "the Bump spent 2 motes");

        const entry = live().log.entries().find(e => e.type === "charm.activated" && e.undo?.flow);
        assert.ok(entry, "the activation entry carries its flow");
        assert.equal(entry.undo.flow.step, 5, "it is a Step 5 activation");
        assert.equal(live().flowLock.isUndone(entry.id), false, "not locked before damage");
        await stage("T3: undo", () => live().undo({ id: entry.id, title: entry.title, undo: entry.undo }));

        await stage("T3: Third Excellency asked again", () => waitFor(() => !!document.querySelector(".ex2e-live-prompt [data-choice='bump']")));
        assert.ok(document.querySelector(".ex2e-live-prompt [data-choice='pass']"), "the Third Excellency prompt is back");
        assert.equal(document.querySelector(".ex2e-live-prompt [data-choice='roll']"), null, "the damage prompt is gone");
        assert.equal(defender.system.motes.peripheral.value, motesBefore, "the motes were refunded");
        await stage("T3: answer pass", () => answerCurrent("pass"));
        await stage("T3: damage prompt again", () => waitFor(() => !!document.querySelector(".ex2e-live-prompt [data-choice='roll']")));
        assert.ok(true, "after Pass the flow reaches the damage prompt again");
      });
    });
  });
}
