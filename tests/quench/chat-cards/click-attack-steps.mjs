// tests/quench/chat-cards/click-attack-steps.mjs
// Real button clicks on the attack card (Defend, manual DV, Third Excellency rerolls, skip
// steps, Counterattack, Homing). Each test renders the card with message.renderHTML(), which
// attaches the production click listeners from module/hooks/chat-cards.mjs, then clicks.
import { sweep } from "../_helpers/cleanup.mjs";
import { assertTestWorld } from "../_helpers/world.mjs";
import { createTempCharacter } from "../_helpers/actors.mjs";
import { createTempCharm } from "../_helpers/charms.mjs";
import { stubStep2Defense, stubCounterattack } from "../_helpers/dialogs.mjs";
import { cleanupOnAfter } from "../_helpers/cleanup.mjs";
import { waitFor, deleteNewMessages } from "../_helpers/wait.mjs";
import {
  cardButton, renderCard, captureNotify, denyOwnership, waitForFlag
} from "../_helpers/card-click.mjs";
import { renderAttackCardContent, ExaltedRoll } from "../../../module/rolls/exalted-roll.mjs";

const DICE = faces => faces.map(face => ({
  face, succs: face === 10 ? 2 : face >= 7 ? 1 : 0,
  cls: face === 10 ? "double-success" : face >= 7 ? "success" : face === 1 ? "one" : "miss"
}));

/** Character with motes and strong Melee/Dodge so Excellency and activation costs are payable. */
async function makeFighter(name, opts = {}) {
  const actor = await createTempCharacter({ name, ...opts });
  await actor.update({
    "system.essence.value": 5,
    "system.motes.peripheral.value": 30,
    "system.motes.peripheral.max": 30,
    "system.motes.personal.value": 10,
    "system.motes.personal.max": 10,
    "system.abilities.melee.value": 4,
    "system.abilities.dodge.value": 4
  });
  return actor;
}
const motes = a => (a.system.motes.peripheral.value ?? 0) + (a.system.motes.personal.value ?? 0);

/** Post an attack card built from a snapshot, the same way rollAttack does. */
async function postAttack(attacker, target, extra = {}) {
  const attack = {
    actorId: attacker.id, actorName: attacker.name,
    targetId: target?.id ?? null, targetName: target?.name ?? "",
    weaponId: null, weaponName: "Q Blade", abilityKey: "melee",
    pool: 6, dice: DICE([9, 8, 7, 3, 2, 2]), successes: 3,
    targetDodgeDV: 2, targetParryDV: 3,
    weaponDamage: 5, addStrength: false, damageType: "lethal",
    targetSoak: 0, targetHardness: 0,
    ...extra
  };
  return ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor: attacker }),
    content: await renderAttackCardContent(attack),
    flags: { exalted2e: { attack } }
  });
}
const atk = m => game.messages.get(m.id).flags.exalted2e.attack;
const SETTLE = () => new Promise(r => setTimeout(r, 300));

export function registerClickAttackSteps(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Attack card click handlers (defense, rerolls, skips, counterattack, homing)", function () {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    // Fails if: .btn-resolve-manual stops reading .manual-dv-input, stops clamping a negative DV to 0, or stops storing defense { type: "manual" }.
    it("[CHAT-CLICKATTACK-01] manual DV resolve stores the typed DV and clamps a negative one to 0", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const attacker = await makeFighter("Q-CA01-Atk");
      try {
        const msg = await postAttack(attacker, null);
        let [el, btn] = await cardButton(msg, ".btn-resolve-manual");
        assert.ok(btn, "manual Resolve button shown when there is no target");
        el.querySelector(".manual-dv-input").value = "2";
        btn.click();
        await waitForFlag(msg, "attack.defense");
        assert.deepEqual(atk(msg).defense, { type: "manual", dv: 2 });
        assert.ok(atk(msg).attackSuccessFired, "3 successes vs DV 2 is a hit, so the attackSuccess hook fired");

        const msg2 = await postAttack(attacker, null);
        [el, btn] = await cardButton(msg2, ".btn-resolve-manual");
        el.querySelector(".manual-dv-input").value = "-5";
        btn.click();
        await waitForFlag(msg2, "attack.defense");
        assert.equal(atk(msg2).defense.dv, 0, "negative DV clamped");
        const fresh = await renderCard(msg2);
        assert.notOk(fresh.querySelector(".btn-resolve-manual"), "Resolve button gone after resolving");
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: .btn-defend stops recording the chosen DV, stops recording Third Excellency / Counterattack eligibility, or stops stamping the on-hit soak-reduction effect on a hit.
    it("[CHAT-CLICKATTACK-02] Defend (Dodge) records the DV, defender eligibility flags and the on-hit soak reduction", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const attacker = await makeFighter("Q-CA02-Atk");
      const target   = await makeFighter("Q-CA02-Tgt");
      await createTempCharm(target, { name: "Q Third Dodge", excellency: "third", ability: "dodge" });
      await createTempCharm(target, { name: "Q Riposte", keywords: ["Counterattack"], ability: "melee" });
      await stubStep2Defense([{ charmIds: [], firstExcDice: 0, secondExcSucc: 0, moteType: "peripheral" }]);
      try {
        const msg = await postAttack(attacker, target, { soakReductionOnHit: { bashing: 1, lethal: 0, duration: "untilNextAction" } });
        const [, btn] = await cardButton(msg, '.btn-defend[data-defense-type="dodge"]');
        btn.click();
        await waitForFlag(msg, "attack.defense");
        const a = atk(msg);
        assert.deepEqual(a.defense, { type: "dodge", dv: 2 });
        assert.deepEqual(a.defenseCharms, []);
        assert.equal(a.defenderExcKey, "dodge");
        assert.isTrue(a.defenderHasThirdExc, "Third Excellency for Dodge detected");
        assert.isTrue(a.defenderHasCounterattack, "Counterattack-keyword charm detected");
        await waitFor(() => target.effects.some(e => e.name === game.i18n.localize("EX2E.SoakReductionOnHit")));
        const fresh = await renderCard(msg);
        assert.notOk(fresh.querySelector(".btn-defend"), "Defend buttons are gone once a defense is chosen");
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: cancelling the Step 2 dialog still records a defense.
    it("[CHAT-CLICKATTACK-03] Defend with a cancelled Step 2 dialog changes nothing", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const attacker = await makeFighter("Q-CA03-Atk");
      const target   = await makeFighter("Q-CA03-Tgt");
      const queue = await stubStep2Defense([null]);
      try {
        const msg = await postAttack(attacker, target);
        const [, btn] = await cardButton(msg, '.btn-defend[data-defense-type="parry"]');
        btn.click();
        await waitFor(() => queue.length === 0);
        await SETTLE();
        assert.notOk(atk(msg).defense, "no defense recorded");
        assert.ok((await renderCard(msg)).querySelector(".btn-defend"), "Defend buttons still offered");
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: a sustained perfect-defense effect stops auto-applying (the Step 2 dialog opens or the perfect defense is not recorded).
    it("[CHAT-CLICKATTACK-04] Defend with a sustained perfect-defense effect applies it without opening the dialog", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const attacker = await makeFighter("Q-CA04-Atk");
      const target   = await makeFighter("Q-CA04-Tgt");
      await target.createEmbeddedDocuments("ActiveEffect", [{
        name: "Q Sustained Perfect Dodge", disabled: false,
        flags: { exalted2e: { sustainedPerfectDefense: { type: "dodge" } } }
      }]);
      const queue = await stubStep2Defense([]);   // an empty queue throws if the dialog opens
      try {
        const msg = await postAttack(attacker, target);
        const [, btn] = await cardButton(msg, '.btn-defend[data-defense-type="dodge"]');
        btn.click();
        await waitForFlag(msg, "attack.defense");
        const a = atk(msg);
        assert.equal(a.perfectDefenseCharm, "Q Sustained Perfect Dodge");
        assert.equal(a.perfectDefenseType, "dodge");
        assert.deepEqual(a.defenseCharms, ["Q Sustained Perfect Dodge"]);
        assert.equal(queue.length, 0, "dialog never consulted");
        assert.notOk((await renderCard(msg)).querySelector(".btn-roll-damage"), "a perfect dodge leaves no damage to roll");
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: .btn-defend lets a user who does not own the target pick the defense.
    it("[CHAT-CLICKATTACK-05] Defend by a user who does not own the target warns and records nothing", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const attacker = await makeFighter("Q-CA05-Atk");
      const target   = await makeFighter("Q-CA05-Tgt");
      const warns = captureNotify("warn");
      try {
        const msg = await postAttack(attacker, target);
        denyOwnership(target);
        const [, btn] = await cardButton(msg, '.btn-defend[data-defense-type="dodge"]');
        btn.click();
        await waitFor(() => warns.length > 0);
        assert.equal(warns[0], game.i18n.localize("EX2E.DefenseNotAllowed"));
        assert.notOk(atk(msg).defense);
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: Second Excellency successes stop raising the DV, stop spending 2 motes per success, or the spend is skipped.
    it("[CHAT-CLICKATTACK-06] Defend with Second Excellency raises the DV and spends the motes", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const attacker = await makeFighter("Q-CA06-Atk");
      const target   = await makeFighter("Q-CA06-Tgt");
      const motesBefore = motes(target);
      await stubStep2Defense([{ charmIds: [], firstExcDice: 0, secondExcSucc: 2, moteType: "peripheral" }]);
      try {
        const msg = await postAttack(attacker, target);
        const [, btn] = await cardButton(msg, '.btn-defend[data-defense-type="dodge"]');
        btn.click();
        await waitForFlag(msg, "attack.defense");
        assert.equal(atk(msg).defense.dv, 2 + 2, "base Dodge DV 2 plus 2 Excellency successes");
        assert.equal(atk(msg).defenderSecondExcSucc, 2);
        assert.equal(motesBefore - motes(target), 4, "2 successes cost 4 motes");
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: the Excellency spend failing (no motes) still records the defense.
    it("[CHAT-CLICKATTACK-07] Defend with Excellency but no motes records no defense", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const attacker = await makeFighter("Q-CA07-Atk");
      const target   = await makeFighter("Q-CA07-Tgt");
      await target.update({
        "system.motes.peripheral.value": 0, "system.motes.personal.value": 0
      });
      const queue = await stubStep2Defense([{ charmIds: [], firstExcDice: 0, secondExcSucc: 3, moteType: "peripheral" }]);
      try {
        const msg = await postAttack(attacker, target);
        const [, btn] = await cardButton(msg, '.btn-defend[data-defense-type="dodge"]');
        btn.click();
        await waitFor(() => queue.length === 0);
        await SETTLE();
        assert.notOk(atk(msg).defense, "no defense without motes");
        assert.equal(motes(target), 0);
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: a Perfect Parry reflexive charm picked in Step 2 stops being activated and recorded as the perfect defense.
    it("[CHAT-CLICKATTACK-08] Defend (Parry) with a Perfect Parry charm activates it and records the perfect defense", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const attacker = await makeFighter("Q-CA08-Atk");
      const target   = await makeFighter("Q-CA08-Tgt");
      const charm = await createTempCharm(target, {
        name: "Q Perfect Parry", charmType: "reflexive", steps: [2], ability: "melee",
        perfectDefenseType: "parry", cost: { motes: 3 }
      });
      const motesBefore = motes(target);
      await stubStep2Defense([{ charmIds: [charm.id], firstExcDice: 0, secondExcSucc: 0, moteType: "peripheral" }]);
      try {
        const msg = await postAttack(attacker, target);
        const [, btn] = await cardButton(msg, '.btn-defend[data-defense-type="parry"]');
        btn.click();
        await waitForFlag(msg, "attack.defense");
        const a = atk(msg);
        assert.equal(a.perfectDefenseCharm, "Q Perfect Parry");
        assert.equal(a.perfectDefenseType, "parry");
        assert.deepEqual(a.defenseCharms, ["Q Perfect Parry"]);
        assert.equal(motesBefore - motes(target), 3, "charm cost paid by the click");
        assert.equal(a.defense.type, "parry");
      } finally {
        await deleteNewMessages(before);
      }
    });

    /** Attack with a hit and a pending Third Excellency step for the attacker. */
    const rerollAttack = (attacker, target, extra = {}) => postAttack(attacker, target, {
      defense: { type: "manual", dv: 0 }, attackerHasThirdExc: true, attackerExcKey: "melee",
      dice: DICE([9, 2, 3]), pool: 3, successes: 1, ...extra
    });

    // Fails if: the attacker reroll stops paying the Third Excellency cost, stops rerolling only failed dice (the 9 must survive), or stops marking the step used.
    it("[CHAT-CLICKATTACK-09] attacker Third Excellency reroll pays the charm, keeps successes and marks the step used", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const attacker = await makeFighter("Q-CA09-Atk");
      const target   = await makeFighter("Q-CA09-Tgt");
      await createTempCharm(attacker, { name: "Q Third Melee", excellency: "third", ability: "melee", cost: { motes: 4 } });
      const motesBefore = motes(attacker);
      try {
        const msg = await rerollAttack(attacker, target);
        const [, btn] = await cardButton(msg, ".btn-attacker-reroll");
        assert.ok(btn, "Step 4 reroll button shown");
        btn.click();
        await waitForFlag(msg, "attack.thirdExcUsedByAttacker");
        const a = atk(msg);
        assert.equal(a.dice.length, 3, "same number of dice");
        assert.equal(a.dice[0].face, 9, "the existing success is kept");
        assert.isAtLeast(a.successes, 1);
        assert.equal(motesBefore - motes(attacker), 4, "4 motes spent");
        const fresh = await renderCard(msg);
        assert.notOk(fresh.querySelector(".btn-attacker-reroll"), "reroll button gone");
        assert.ok(game.messages.some(m => !before.has(m.id) && m.id !== msg.id && m.rolls?.length), "the reroll was posted to chat");
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: the reroll runs (or spends anything) when the attacker has no matching Third Excellency charm.
    it("[CHAT-CLICKATTACK-10] attacker reroll without a Third Excellency charm does nothing", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const attacker = await makeFighter("Q-CA10-Atk");
      const target   = await makeFighter("Q-CA10-Tgt");
      const motesBefore = motes(attacker);
      try {
        const msg = await rerollAttack(attacker, target);
        const [, btn] = await cardButton(msg, ".btn-attacker-reroll");
        btn.click();
        await SETTLE();
        assert.notOk(atk(msg).thirdExcUsedByAttacker);
        assert.equal(motes(attacker), motesBefore, "nothing spent");
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: reroll and skip buttons stop checking ownership of the attacker.
    it("[CHAT-CLICKATTACK-11] attacker reroll and Step 4 skip warn when the user does not own the attacker", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const attacker = await makeFighter("Q-CA11-Atk");
      const target   = await makeFighter("Q-CA11-Tgt");
      await createTempCharm(attacker, { name: "Q Third Melee", excellency: "third", ability: "melee", cost: { motes: 4 } });
      const warns = captureNotify("warn");
      try {
        const msg = await rerollAttack(attacker, target);
        denyOwnership(attacker);
        const el = await renderCard(msg);
        el.querySelector(".btn-attacker-reroll").click();
        await waitFor(() => warns.length >= 1);
        el.querySelector(".btn-attacker-pass").click();
        await waitFor(() => warns.length >= 2);
        assert.deepEqual(warns, [game.i18n.localize("EX2E.DefenseNotAllowed"), game.i18n.localize("EX2E.DefenseNotAllowed")]);
        assert.notOk(atk(msg).thirdExcUsedByAttacker);
        assert.notOk(atk(msg).step4Passed);
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: the defender reroll stops adding floor(ability / 2) to the DV, stops paying the charm, or stops marking the step used.
    it("[CHAT-CLICKATTACK-12] defender Third Excellency adds half the defense ability to the DV and pays the charm", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const attacker = await makeFighter("Q-CA12-Atk");
      const target   = await makeFighter("Q-CA12-Tgt");   // Dodge 4 -> +2
      await createTempCharm(target, { name: "Q Third Dodge", excellency: "third", ability: "dodge", cost: { motes: 4 } });
      const motesBefore = motes(target);
      try {
        const msg = await postAttack(attacker, target, {
          defense: { type: "dodge", dv: 3 }, defenderHasThirdExc: true, defenderExcKey: "dodge"
        });
        const [, btn] = await cardButton(msg, ".btn-defender-reroll");
        assert.ok(btn, "Step 5 button shown (attacker has no Step 4)");
        btn.click();
        await waitForFlag(msg, "attack.thirdExcUsedByDefender");
        assert.equal(atk(msg).defense.dv, 5, "3 + floor(4 / 2)");
        assert.equal(motesBefore - motes(target), 4);
        await waitFor(async () => !(await renderCard(msg)).querySelector(".btn-defender-reroll"));
        assert.notOk((await renderCard(msg)).querySelector(".btn-defender-reroll"));
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: the defender reroll runs without ownership or without the charm.
    it("[CHAT-CLICKATTACK-13] defender reroll warns for a non-owner and does nothing without the charm", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const attacker = await makeFighter("Q-CA13-Atk");
      const target   = await makeFighter("Q-CA13-Tgt");
      const warns = captureNotify("warn");
      try {
        const msg = await postAttack(attacker, target, {
          defense: { type: "dodge", dv: 3 }, defenderHasThirdExc: true, defenderExcKey: "dodge"
        });
        const el = await renderCard(msg);
        el.querySelector(".btn-defender-reroll").click();    // owner, but no charm
        await SETTLE();
        assert.equal(warns.length, 0, "no warning for the owner");
        assert.notOk(atk(msg).thirdExcUsedByDefender);
        assert.equal(atk(msg).defense.dv, 3);

        denyOwnership(target);
        el.querySelector(".btn-defender-pass").click();
        await waitFor(() => warns.length === 1);
        assert.equal(warns[0], game.i18n.localize("EX2E.DefenseNotAllowed"));
        assert.notOk(atk(msg).step5Passed);
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: the skip buttons stop advancing step4Passed / step5Passed so the card never reaches the damage step.
    it("[CHAT-CLICKATTACK-14] skipping Step 4 and Step 5 advances the card to Roll Damage", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const attacker = await makeFighter("Q-CA14-Atk");
      const target   = await makeFighter("Q-CA14-Tgt");
      try {
        const msg = await postAttack(attacker, target, {
          defense: { type: "manual", dv: 0 }, attackerHasThirdExc: true, attackerExcKey: "melee",
          defenderHasThirdExc: true, defenderExcKey: "dodge"
        });
        let el = await renderCard(msg);
        assert.ok(el.querySelector(".btn-attacker-pass"), "Step 4 pending");
        assert.notOk(el.querySelector(".btn-roll-damage"), "no damage yet");
        el.querySelector(".btn-attacker-pass").click();
        await waitForFlag(msg, "attack.step4Passed");
        el = await renderCard(msg);
        assert.ok(el.querySelector(".btn-defender-pass"), "Step 5 now pending");
        el.querySelector(".btn-defender-pass").click();
        await waitForFlag(msg, "attack.step5Passed");
        el = await renderCard(msg);
        assert.ok(el.querySelector(".btn-roll-damage"), "damage step unlocked");
        assert.ok(atk(msg).attackSuccessFired, "attackSuccess fired when the card became final");
      } finally {
        await deleteNewMessages(before);
      }
    });

    /** Hit with a pending Step 9 for a defender holding a Counterattack charm. */
    async function counterSetup(name) {
      const attacker = await makeFighter(`${name}-Atk`);
      const target   = await makeFighter(`${name}-Tgt`);
      const charm = await createTempCharm(target, { name: `${name} Riposte`, keywords: ["Counterattack"], ability: "melee", cost: { motes: 2 } });
      const msg = await postAttack(attacker, target, { defense: { type: "manual", dv: 0 }, defenderHasCounterattack: true });
      return { attacker, target, charm, msg };
    }

    // Fails if: the Counterattack click stops activating the charm, stops firing the flagged counter attack at the original attacker, or stops recording the trigger on the card.
    it("[CHAT-CLICKATTACK-15] Counterattack activates the charm, fires a flagged attack at the attacker and unlocks Roll Damage", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const { attacker, target, charm, msg } = await counterSetup("Q-CA15");
      const weaponId = target.items.find(i => i.type === "weapon")?.id ?? "w";
      await stubCounterattack([{ charmId: charm.id, weaponId, modeIndex: 0 }]);
      const calls = [];
      const orig = ExaltedRoll.rollAttack;
      ExaltedRoll.rollAttack = async (actor, wId, opts) => { calls.push({ actor, wId, opts }); return { id: "fake-counter-id" }; };
      cleanupOnAfter(() => { ExaltedRoll.rollAttack = orig; });
      const motesBefore = motes(target);
      try {
        const [, btn] = await cardButton(msg, ".btn-counterattack");
        assert.ok(btn, "Step 9 button shown");
        assert.notOk((await renderCard(msg)).querySelector(".btn-roll-damage"), "damage locked while Step 9 pending");
        btn.click();
        await waitForFlag(msg, "attack.counterattackTriggered");
        assert.equal(calls.length, 1);
        assert.equal(calls[0].actor.id, target.id, "the defender attacks");
        assert.equal(calls[0].wId, weaponId);
        assert.isTrue(calls[0].opts.isCounterattack);
        assert.equal(calls[0].opts.originalAttackMessageId, msg.id);
        assert.equal(calls[0].opts.explicitTargetActor.id, attacker.id, "aimed back at the original attacker");
        assert.deepEqual(calls[0].opts.extraKeywords, []);
        assert.equal(atk(msg).counterattackMessageId, "fake-counter-id");
        assert.equal(atk(msg).counterattackCharm, `Q-CA15 Riposte`);
        assert.equal(motesBefore - motes(target), 2, "charm cost paid");
        assert.ok((await renderCard(msg)).querySelector(".btn-roll-damage"), "Roll Damage unlocked");
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: cancelling the Counterattack dialog still triggers the counter, or Skip stops setting step9Passed.
    it("[CHAT-CLICKATTACK-16] Counterattack cancelled does nothing and Skip unlocks Roll Damage", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const { target, msg } = await counterSetup("Q-CA16");
      const queue = await stubCounterattack([null]);
      const orig = ExaltedRoll.rollAttack;
      let fired = 0;
      ExaltedRoll.rollAttack = async () => { fired++; return null; };
      cleanupOnAfter(() => { ExaltedRoll.rollAttack = orig; });
      const motesBefore = motes(target);
      try {
        const el = await renderCard(msg);
        el.querySelector(".btn-counterattack").click();
        await waitFor(() => queue.length === 0);
        await SETTLE();
        assert.equal(fired, 0, "no counter attack");
        assert.notOk(atk(msg).counterattackTriggered);
        assert.equal(motes(target), motesBefore);

        el.querySelector(".btn-skip-counterattack").click();
        await waitForFlag(msg, "attack.step9Passed");
        assert.ok((await renderCard(msg)).querySelector(".btn-roll-damage"), "Roll Damage unlocked after Skip");
        assert.equal(fired, 0);
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: Counterattack / Skip run for a user who does not own the defender.
    it("[CHAT-CLICKATTACK-17] Counterattack and Skip warn when the user does not own the defender", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const { target, msg } = await counterSetup("Q-CA17");
      const warns = captureNotify("warn");
      try {
        denyOwnership(target);
        const el = await renderCard(msg);
        el.querySelector(".btn-counterattack").click();
        await waitFor(() => warns.length >= 1);
        el.querySelector(".btn-skip-counterattack").click();
        await waitFor(() => warns.length >= 2);
        assert.ok(warns.every(w => w === game.i18n.localize("EX2E.DefenseNotAllowed")));
        assert.notOk(atk(msg).step9Passed);
        assert.notOk(atk(msg).counterattackTriggered);
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: the Homing re-attack stops marking the original card as fired (button stays) or stops firing a new attack with the same weapon, mode and target.
    it("[CHAT-CLICKATTACK-18] Homing re-attack fires once with the same weapon, mode and target", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const attacker = await makeFighter("Q-CA18-Atk");
      const target   = await makeFighter("Q-CA18-Tgt");
      const calls = [];
      const orig = ExaltedRoll.rollAttack;
      ExaltedRoll.rollAttack = async (actor, wId, opts) => { calls.push({ actor, wId, opts }); return null; };
      cleanupOnAfter(() => { ExaltedRoll.rollAttack = orig; });
      try {
        const msg = await postAttack(attacker, target, {
          defense: { type: "manual", dv: 9 }, homingAttack: true, weaponId: "w-homing", modeIndex: 2
        });
        const [, btn] = await cardButton(msg, ".btn-homing-reattack");
        assert.ok(btn, "Homing button shown on a miss");
        btn.click();
        await waitForFlag(msg, "attack.homingReattackFired");
        await waitFor(() => calls.length === 1);
        assert.equal(calls[0].actor.id, attacker.id);
        assert.equal(calls[0].wId, "w-homing");
        assert.equal(calls[0].opts.modeIndex, 2);
        assert.equal(calls[0].opts.explicitTargetActor.id, target.id);
        assert.isTrue(calls[0].opts.isHomingReattack);
        await waitFor(async () => !(await renderCard(msg)).querySelector(".btn-homing-reattack"));
        assert.notOk((await renderCard(msg)).querySelector(".btn-homing-reattack"), "button gone after use");

        // Not owner: warns and fires nothing more.
        const warns = captureNotify("warn");
        const msg2 = await postAttack(attacker, target, { defense: { type: "manual", dv: 9 }, homingAttack: true });
        denyOwnership(attacker);
        (await renderCard(msg2)).querySelector(".btn-homing-reattack").click();
        await waitFor(() => warns.length === 1);
        assert.equal(calls.length, 1);
        assert.notOk(atk(msg2).homingReattackFired);
      } finally {
        await deleteNewMessages(before);
      }
    });
  });
}
