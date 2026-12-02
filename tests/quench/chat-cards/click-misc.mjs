// tests/quench/chat-cards/click-misc.mjs
// Real clicks on the remaining chat-card buttons: Roll Act of Villainy, the GM roll pool Roll
// button, the flurry attack button, and the on-hit effects that fire when a Defend click turns
// an attack card into a hit (essence and Willpower drain).
import { sweep, cleanupOnAfter } from "../_helpers/cleanup.mjs";
import { assertTestWorld } from "../_helpers/world.mjs";
import { createTempCharacter } from "../_helpers/actors.mjs";
import { stubStep2Defense } from "../_helpers/dialogs.mjs";
import { waitFor, deleteNewMessages } from "../_helpers/wait.mjs";
import { TPL } from "../_helpers/chat-cards.mjs";
import {
  cardButton, renderCard, captureNotify, denyOwnership, stubExaltedFaces, waitForFlag
} from "../_helpers/card-click.mjs";
import { resolveUserActor } from "../../../module/helpers/targeting.mjs";
import { renderAttackCardContent, ExaltedRoll } from "../../../module/rolls/exalted-roll.mjs";

const SETTLE = () => new Promise(r => setTimeout(r, 300));
const motes = a => (a.system.motes.peripheral.value ?? 0) + (a.system.motes.personal.value ?? 0);

export function registerClickMisc(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Act of Villainy, GM pool, flurry and on-hit effect clicks", function () {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    async function postVillainy(actor, pool = 4) {
      const aov = {
        actorId: actor.id, actorName: actor.name, pool, stunt: 0,
        selectedVirtues: [{ key: "valor", label: "EX2E.VirtueValor", value: pool }], rolled: false
      };
      return ChatMessage.create({
        content: await foundry.applications.handlebars.renderTemplate(TPL("act-of-villainy-card"), aov),
        flags: { exalted2e: { actOfVillainy: aov } }
      });
    }

    // Fails if: the Roll button stops rolling the virtue pool, stops lowering Limit by the successes, or leaves the card open (Roll button still offered).
    it("[CHAT-CLICKMISC-01] Roll Act of Villainy rolls the pool, lowers Limit and closes the card", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const actor = await createTempCharacter({ name: "Q-CM01-Villain" });
      await actor.update({ "system.limit": 5 });
      const calls = await stubExaltedFaces([10, 10, 8, 2]);     // 2 + 2 + 1 = 5 successes
      try {
        const msg = await postVillainy(actor);
        const [, btn] = await cardButton(msg, "[data-action='rollActOfVillainy']");
        assert.ok(btn, "Roll button present");
        btn.click();
        await waitForFlag(msg, "actOfVillainy.rolled");
        assert.equal(calls.length, 1, "one roll");
        assert.equal(actor.system.limit, 0, "Limit 5 - 5 successes");
        assert.ok(game.messages.some(m => !before.has(m.id) && m.id !== msg.id && m.rolls?.length), "the roll was posted to chat");
        await waitFor(async () => !(await renderCard(msg)).querySelector("[data-action='rollActOfVillainy']"));
        assert.notOk((await renderCard(msg)).querySelector("[data-action='rollActOfVillainy']"), "no Roll button after");
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: a user who does not own the actor can roll the Act of Villainy.
    it("[CHAT-CLICKMISC-02] Roll Act of Villainy by a non-owner warns and rolls nothing", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const actor = await createTempCharacter({ name: "Q-CM02-Villain" });
      await actor.update({ "system.limit": 5 });
      const warns = captureNotify("warn");
      const calls = await stubExaltedFaces([10]);
      try {
        const msg = await postVillainy(actor);
        denyOwnership(actor);
        const [, btn] = await cardButton(msg, "[data-action='rollActOfVillainy']");
        btn.click();
        await waitFor(() => warns.length === 1);
        assert.equal(warns[0], game.i18n.localize("EX2E.NotOwner"));
        assert.equal(calls.length, 0);
        assert.isFalse(btn.disabled, "button stays usable");
        assert.equal(actor.system.limit, 5);
        assert.isFalse(game.messages.get(msg.id).flags.exalted2e.actOfVillainy.rolled);
      } finally {
        await deleteNewMessages(before);
      }
    });

    async function postPool() {
      const cardData = {
        description: "Q CM pool", traits: ["strength"], traitLabels: ["strength"], traitList: "strength",
        difficulty: 1, rolls: []
      };
      return ChatMessage.create({
        content: await foundry.applications.handlebars.renderTemplate(TPL("gm-roll-pool-card"), cardData),
        flags: { exalted2e: { gmRollPool: cardData } },
        speaker: ChatMessage.getSpeaker({ user: game.user })
      });
    }
    const poolRolls = m => game.messages.get(m.id).flags.exalted2e.gmRollPool.rolls;

    /** Make `actor` the viewer's character for the test, restoring it afterwards. */
    async function actAs(actor) {
      const prev = game.user.character?.id ?? null;
      await game.user.update({ character: actor?.id ?? null });
      canvas?.tokens?.releaseAll?.();     // a character change makes Foundry select a scene token
      cleanupOnAfter(async () => {
        await game.user.update({ character: prev });
        canvas?.tokens?.releaseAll?.();
      });
    }

    // Fails if: the GM pool Roll button stops rolling the viewer's actor, stops recording one row, stops showing done, or lets the same actor roll twice.
    it("[CHAT-CLICKMISC-03] GM pool Roll button rolls for the viewer's actor once and then shows done", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const actor = await createTempCharacter({ name: "Q-CM03-Roller" });
      await actAs(actor);
      const warns = captureNotify("warn");
      const calls = await stubExaltedFaces([8]);           // 1 success
      try {
        const msg = await postPool();
        const [, btn] = await cardButton(msg, ".btn-gm-pool-roll");
        assert.isFalse(btn.disabled, "enabled before rolling");
        btn.click();
        await waitFor(() => poolRolls(msg).length === 1);
        assert.equal(calls.length, 1);
        assert.equal(poolRolls(msg)[0].actorId, actor.id);
        await waitFor(() => btn.disabled);
        assert.ok(btn.classList.contains("ex2e-btn--done"), "done state on the clicked button");

        btn.disabled = false;                                // force a second attempt past the disabled guard
        btn.click();
        await waitFor(() => warns.length === 1);
        assert.equal(warns[0], game.i18n.format("EX2E.GmRollAlreadyRolled", { name: actor.name }));
        await SETTLE();
        assert.equal(poolRolls(msg).length, 1, "still one row");
        assert.equal(calls.length, 1, "no second roll");
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: clicking Roll with no character selected rolls anyway instead of warning.
    it("[CHAT-CLICKMISC-04] GM pool Roll button with no character warns and rolls nothing", async function () {
      const before = new Set(game.messages.map(m => m.id));
      await actAs(null);
      if (resolveUserActor()) return this.skip();           // a controlled token still resolves to an actor
      const warns = captureNotify("warn");
      const calls = await stubExaltedFaces([8]);
      try {
        const msg = await postPool();
        const [, btn] = await cardButton(msg, ".btn-gm-pool-roll");
        btn.click();
        await waitFor(() => warns.length === 1);
        assert.equal(warns[0], game.i18n.localize("EX2E.GmRollNoCharacter"));
        assert.equal(calls.length, 0);
        assert.equal(poolRolls(msg).length, 0);
      } finally {
        await deleteNewMessages(before);
      }
    });

    /** Flurry card from the real template. */
    async function postFlurry(actor, weaponId) {
      const content = await foundry.applications.handlebars.renderTemplate(TPL("flurry-declared"), {
        actorId: actor.id, actorName: actor.name, count: 2, dicePenalty: 1, speed: 5, dvPenalty: 2,
        actions: [{ name: "Q Slash", speed: 5, dvMod: 1, isAttack: true, weaponId, modeIndex: 1 }]
      });
      return ChatMessage.create({ content, speaker: ChatMessage.getSpeaker({ actor }) });
    }

    // Fails if: the flurry attack button stops dispatching to rollAttack with its weapon and mode, or runs for a non-owner.
    it("[CHAT-CLICKMISC-05] flurry attack button starts the attack with its weapon and mode, and refuses a non-owner", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const actor = await createTempCharacter({ name: "Q-CM05-Flurrier" });
      const calls = [];
      const orig = ExaltedRoll.rollAttack;
      ExaltedRoll.rollAttack = async (a, wId, opts) => { calls.push({ a, wId, opts }); return null; };
      cleanupOnAfter(() => { ExaltedRoll.rollAttack = orig; });
      const warns = captureNotify("warn");
      try {
        const msg = await postFlurry(actor, "q-weapon-1");
        const [, btn] = await cardButton(msg, ".btn-flurry-attack");
        btn.click();
        await waitFor(() => calls.length === 1);
        assert.equal(calls[0].a.id, actor.id);
        assert.equal(calls[0].wId, "q-weapon-1");
        assert.equal(calls[0].opts.modeIndex, 1);

        denyOwnership(actor);
        btn.click();
        await waitFor(() => warns.length === 1);
        assert.equal(warns[0], game.i18n.localize("EX2E.NotOwner"));
        assert.equal(calls.length, 1, "no second attack");
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: confirming a hit through Defend stops running the attack-success effects (essence drain from the target's motes, target Willpower drain).
    it("[CHAT-CLICKMISC-06] a hit confirmed by Defend drains the target's motes and Willpower", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const attacker = await createTempCharacter({ name: "Q-CM06-Atk" });
      const target   = await createTempCharacter({ name: "Q-CM06-Tgt" });
      await target.update({
        "system.essence.value": 5, "system.willpower.max": 8, "system.willpower.value": 8,
        "system.motes.peripheral.value": 20, "system.motes.peripheral.max": 30
      });
      const motesBefore = motes(target);
      await stubStep2Defense([{ charmIds: [], firstExcDice: 0, secondExcSucc: 0, moteType: "peripheral" }]);
      try {
        const attack = {
          actorId: attacker.id, actorName: attacker.name, targetId: target.id, targetName: target.name,
          weaponId: null, weaponName: "Q Drainer", abilityKey: "melee", pool: 6,
          dice: [{ face: 9, succs: 1, cls: "success" }], successes: 6,
          targetDodgeDV: 1, targetParryDV: 1, weaponDamage: 3, addStrength: false, damageType: "lethal",
          targetSoak: 0, targetHardness: 0,
          essenceDrain: { amount: 3, pool: "peripheral" }, targetWillpowerDrain: { amount: 2 }
        };
        const msg = await ChatMessage.create({
          speaker: ChatMessage.getSpeaker({ actor: attacker }),
          content: await renderAttackCardContent(attack),
          flags: { exalted2e: { attack } }
        });
        const [, btn] = await cardButton(msg, '.btn-defend[data-defense-type="dodge"]');
        btn.click();
        await waitForFlag(msg, "attack.defense");
        await waitFor(() => target.system.willpower.value === 6);
        await waitFor(() => motesBefore - motes(target) === 3);
        assert.isTrue(game.messages.get(msg.id).flags.exalted2e.attack.attackSuccessFired);
      } finally {
        await deleteNewMessages(before);
      }
    });
  });
}
