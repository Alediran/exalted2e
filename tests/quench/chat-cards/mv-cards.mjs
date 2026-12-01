// tests/quench/chat-cards/mv-cards.mjs
// Moved out of tests/quench/sheets/chat-card-bugfix.mjs by the Quench reorganization (Phase 2).
// Each describe() block is an exported function. chat-cards/bugfix-batch.mjs calls them in the old order.
import { sweep } from "../_helpers/cleanup.mjs";
import { assertTestWorld } from "../_helpers/world.mjs";
import { createTempCharacter } from "../_helpers/actors.mjs";
import { setCardState, getCardState } from "../../../module/helpers/card-state.mjs";
import { applyActOfVillainyResult, handleResolveActOfVillainyRequest, applyGreaterSignReverse } from "../../../module/hooks/chat-cards.mjs";
import { deleteNewMessages, waitFor, renderToElement, TPL } from "../_helpers/chat-cards.mjs";

export function describeMassVillainySignCards(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Mass combat, villainy and sign cards", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    const mvDie = (face, cls = "") => ({ face, cls });
    // Unit vs unit, hit, one Magnitude lost to damage, failed rout.
    // Health: 2 before, 3 after damage (wrapped track), 5 after the rout reset.
    const MV_MC_BASE = {
      attackerName: "QMV Attacker", defenderName: "QMV Defender",
      attackPool: 6, aimBonus: 0, attackSuccesses: 3, ccrBonus: 1, might: 1, magDiff: 0,
      effectiveSuccesses: 5, defenderDrill: 2, defenderDV: 0,
      heroAttacker: false, heroDefender: false, hit: true, ranged: false,
      atkDiceDetails: [mvDie(7, "success"), mvDie(10, "double-success"), mvDie(3)],
      dmgRating: 5, endurance: 2, armor: 0, dmgSuccesses: 4, endSuccesses: 0, netDamage: 4,
      dmgDiceDetails: [mvDie(8, "success")], endDiceDetails: [mvDie(2)],
      heroDmgPool: 0, soak: 0, minDamage: 0,
      healthBefore: 2, healthAfterDamage: 3, healthAfter: 5, healthMax: 5,
      magBefore: 5, magAfterDamage: 4, magLostToDamage: 1,
      routPool: 3, routFormMod: 0, routDiff: 2, routSuccesses: 0, routHolds: false,
      routDiceDetails: [mvDie(2)], routMagLoss: 2, magAfterRout: 2, hesitating: true,
      showExhaustionButtons: true,
      attackerIsUnit: true, attackerActorId: "qMvAtkUnit000001", attackerCharged: false,
      defenderIsUnit: true, defenderActorId: "qMvDefUnit000001",
      defChokepoint: false, defChokepointLabel: "",
    };
    const exhSel = id => `button[data-card-state="exhaustion.${id}"]`;

    it("[CHAT-MVCARD-01] Exhaustion: the state flag keeps one side's button done after a re-render", async () => {
      const msg = await ChatMessage.create({
        content: await foundry.applications.handlebars.renderTemplate(TPL("mass-combat-result"), MV_MC_BASE),
      });
      try {
        let el = await msg.renderHTML();
        assert.isFalse(el.querySelector(exhSel(MV_MC_BASE.attackerActorId)).disabled, "attacker button starts enabled");

        await setCardState(msg, `exhaustion.${MV_MC_BASE.attackerActorId}`);
        el = await msg.renderHTML();
        const atk = el.querySelector(exhSel(MV_MC_BASE.attackerActorId));
        const def = el.querySelector(exhSel(MV_MC_BASE.defenderActorId));
        assert.isTrue(atk.disabled, "attacker button is disabled after re-render");
        assert.isTrue(atk.classList.contains("ex2e-btn--done"), "attacker button has the done class");
        assert.include(atk.textContent, game.i18n.localize("EX2E.ExhaustionRolled"), "done label shown");
        assert.include(atk.textContent, "QMV Attacker", "done label names the unit");
        assert.ok(atk.querySelector("i.fa-heart-pulse"), "icon is kept");
        assert.isFalse(def.disabled, "the other side can still roll");
      } finally {
        await msg.delete();
      }
    });

    it("[CHAT-MVCARD-02] Exhaustion real path: one click rolls once, then the button stays done", async () => {
      const unit = await Actor.create({
        name: "Q-CBMV-Unit", type: "unit",
        system: { magnitude: { value: 3, max: 3 }, drill: 2, might: 1, endurance: 2, morale: 3 },
      });
      const before = new Set(game.messages.keys());
      try {
        const msg = await ChatMessage.create({
          content: await foundry.applications.handlebars.renderTemplate(TPL("mass-combat-result"), {
            ...MV_MC_BASE, attackerActorId: unit.id, attackerName: unit.name, defenderIsUnit: false,
          }),
        });
        const key = `exhaustion.${unit.id}`;
        const el  = await msg.renderHTML();
        el.querySelector(exhSel(unit.id)).click();
        await waitFor(() => getCardState(game.messages.get(msg.id), key));

        const results = game.messages.contents.filter(m => !before.has(m.id) && m.id !== msg.id);
        assert.equal(results.length, 1, "one Exhaustion result card was posted");

        const again = (await msg.renderHTML()).querySelector(exhSel(unit.id));
        assert.isTrue(again.disabled, "re-rendered button is disabled");
        assert.isTrue(again.classList.contains("ex2e-btn--done"), "re-rendered button has the done class");
      } finally {
        await deleteNewMessages(before);
        await unit.delete();
      }
    });

    // Tasks MV-2 to MV-4 add their it() blocks below this line.
    const mvKvs = card => [...card.querySelectorAll(".ex2e-card__kv")]
      .map(r => [r.firstElementChild.textContent.trim(), r.lastElementChild.textContent.trim()]);

    it("[CHAT-MVCARD-03] Mass combat failed rout: Health row shows post-damage health, rout section shows the reset", async () => {
      const healthLabel = game.i18n.localize("EX2E.UnitHealth");
      const resetLabel  = game.i18n.localize("EX2E.MassCombatHealthReset");

      const failed = (await renderToElement(TPL("mass-combat-result"), MV_MC_BASE)).querySelector(".ex2e-card");
      assert.deepInclude(mvKvs(failed), [healthLabel, "2 → 3"], "Health row shows the post-damage value");
      assert.deepInclude(mvKvs(failed), [resetLabel, "5"], "rout section shows the reset to max");

      const held = (await renderToElement(TPL("mass-combat-result"), {
        ...MV_MC_BASE, routHolds: true, routSuccesses: 3, routMagLoss: 0,
        healthAfter: 3, magAfterRout: 4, hesitating: false,
      })).querySelector(".ex2e-card");
      assert.deepInclude(mvKvs(held), [healthLabel, "2 → 3"], "same Health row when the rout holds");
      assert.notOk(mvKvs(held).some(([label]) => label === resetLabel), "no reset row when the rout holds");
    });

    it("[CHAT-MVCARD-04] Act of Villainy: resolving the roll lowers Limit and re-renders the card as Rolled", async () => {
      const { _resolveActOfVillainy } = await import("../../../module/hooks/chat-cards.mjs");
      const actor = await createTempCharacter({ name: "Q-CBMV-Villain" });
      await actor.update({ "system.limit": 5 });
      const aov = {
        actorId: actor.id, actorName: actor.name, pool: 4, stunt: 0,
        selectedVirtues: [{ key: "valor", label: "EX2E.VirtueValor", value: 4 }], rolled: false,
      };
      const msg = await ChatMessage.create({
        content: await foundry.applications.handlebars.renderTemplate(TPL("act-of-villainy-card"), aov),
        flags: { exalted2e: { actOfVillainy: aov } },
      });
      try {
        assert.include(msg.content, 'data-action="rollActOfVillainy"', "card starts with the Roll button");

        await _resolveActOfVillainy(msg, 2);
        assert.equal(actor.system.limit, 3, "Limit lowered by the successes");
        assert.isTrue(msg.flags.exalted2e.actOfVillainy.rolled, "flag says rolled");
        assert.notInclude(msg.content, 'data-action="rollActOfVillainy"', "stored content has no Roll button");

        const el = await msg.renderHTML();
        assert.notOk(el.querySelector("[data-action='rollActOfVillainy']"), "re-render has no Roll button");
        assert.equal(el.querySelector(".ex2e-card__banner--info .ex2e-card__banner-text")?.textContent,
          game.i18n.localize("EX2E.Rolled"), "Rolled banner shows");
        assert.include(el.querySelector(".ex2e-card__subtitle")?.textContent ?? "", "Q-CBMV-Villain",
          "creation data kept");

        await _resolveActOfVillainy(msg, 2);
        assert.equal(actor.system.limit, 3, "a second resolve does nothing");
      } finally {
        await msg.delete();
      }
    });

    it("[CHAT-MVCARD-05] Greater Sign: Reverse re-renders the stored content as reversed", async () => {
      const actor = await createTempCharacter({ name: "Q-CBMV-Sign" });
      await actor.update({
        "system.exaltType":    "sidereal",
        "system.essence.value": 4,
        "system.motes.peripheral.value": 20,
        "system.splat.sidereal.colleges.journeys.the_captain":     3,
        "system.splat.sidereal.colleges.journeys.the_gull":        3,
        "system.splat.sidereal.colleges.journeys.the_mast":        3,
        "system.splat.sidereal.colleges.journeys.the_messenger":   3,
        "system.splat.sidereal.colleges.journeys.the_ships_wheel": 3,
      });
      const [item] = await actor.createEmbeddedDocuments("Item", [{
        name: "Q CBMV Greater Sign", type: "animapower",
        system: { exaltType: "sidereal", caste: "journeys", isGreaterSign: true, active: false },
      }]);
      const { _activateGreaterSign } = await import("../../../module/sheets/actor/character-sheet.mjs");
      const before = new Set(game.messages.keys());
      let msg = null;
      try {
        assert.isTrue(await _activateGreaterSign(actor, item), "activation succeeded");
        msg = await waitFor(() => game.messages.contents
          .findLast(m => m.flags?.exalted2e?.signActivation?.itemId === item.id));
        assert.include(msg.content, "fa-rotate-left", "card starts with the active Reverse button");

        const el = await msg.renderHTML();
        el.querySelector(".btn-reverse-sign").click();
        await waitFor(() => game.messages.get(msg.id)?.flags?.exalted2e?.signActivation?.reversed);

        const stored = document.createElement("div");
        stored.innerHTML = game.messages.get(msg.id).content;
        const btn = stored.querySelector(".btn-reverse-sign");
        assert.isTrue(btn.disabled, "stored button is disabled");
        assert.isTrue(btn.classList.contains("is-reversed"), "stored button has the reversed style");
        assert.include(btn.textContent, game.i18n.localize("EX2E.GreaterSignReversed"), "stored button says Reversed");
        assert.notOk(stored.querySelector(".fa-rotate-left"), "no active Reverse button left in the content");
        assert.ok(stored.querySelector(".ex2e-card__icon i.fa-route"), "caste icon kept");
        assert.isFalse(actor.items.get(item.id).system.active, "sign is inactive after Reverse");
      } finally {
        await deleteNewMessages(before);
      }
    });
  });
}

export function describeActorOwnerProxy(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Actor-owner proxy: Act of Villainy and Greater Sign", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    const OWNER = () => CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER;
    // A player who is not the author and not a GM. The permission check reads only id, isGM and role.
    const stubPlayer = () => ({ id: "qCb2PlayerStub01", isGM: false, role: CONST.USER_ROLES.PLAYER });

    async function postVillainyCard(actor, { pool = 4, stunt = 0 } = {}) {
      const aov = {
        actorId: actor.id, actorName: actor.name, pool, stunt,
        selectedVirtues: [{ key: "valor", label: "EX2E.VirtueValor", value: pool }], rolled: false,
      };
      return ChatMessage.create({
        content: await foundry.applications.handlebars.renderTemplate(TPL("act-of-villainy-card"), aov),
        flags: { exalted2e: { actOfVillainy: aov } },
      });
    }

    async function activateSign(name) {
      const actor = await createTempCharacter({ name });
      await actor.update({
        "system.exaltType":    "sidereal",
        "system.essence.value": 4,
        "system.motes.peripheral.value": 20,
        "system.splat.sidereal.colleges.journeys.the_captain":     3,
        "system.splat.sidereal.colleges.journeys.the_gull":        3,
        "system.splat.sidereal.colleges.journeys.the_mast":        3,
        "system.splat.sidereal.colleges.journeys.the_messenger":   3,
        "system.splat.sidereal.colleges.journeys.the_ships_wheel": 3,
      });
      const [item] = await actor.createEmbeddedDocuments("Item", [{
        name: `${name} Greater Sign`, type: "animapower",
        system: { exaltType: "sidereal", caste: "journeys", isGreaterSign: true, active: false },
      }]);
      const { _activateGreaterSign } = await import("../../../module/sheets/actor/character-sheet.mjs");
      assert.isTrue(await _activateGreaterSign(actor, item), "activation succeeded");
      const msg = await waitFor(() => game.messages.contents
        .findLast(m => m.flags?.exalted2e?.signActivation?.itemId === item.id));
      return { actor, item, msg };
    }

    it("[CHAT-MVCARD-06] an actor owner who is not the author resolves the card through the GM-side function", async () => {
      const actor = await createTempCharacter({ name: "Q-CB2AV1" });
      await actor.update({ "system.limit": 5, ownership: { default: OWNER() } });
      const before = new Set(game.messages.map(m => m.id));
      const msg = await postVillainyCard(actor);
      try {
        assert.isTrue(await applyActOfVillainyResult(msg, { successes: 2 }, stubPlayer()), "accepted");
        assert.equal(actor.system.limit, 3, "Limit lowered by the successes");
        const fresh = game.messages.get(msg.id);
        assert.isTrue(fresh.flags.exalted2e.actOfVillainy.rolled, "flag says rolled");
        assert.notInclude(fresh.content, 'data-action="rollActOfVillainy"', "stored content has no Roll button");
      } finally {
        await deleteNewMessages(before);
      }
    });

    it("[CHAT-MVCARD-07] a user who does not own the actor is rejected and nothing changes", async () => {
      const actor = await createTempCharacter({ name: "Q-CB2AV2" });
      await actor.update({ "system.limit": 5 });
      const before = new Set(game.messages.map(m => m.id));
      const msg = await postVillainyCard(actor);
      try {
        assert.isFalse(await applyActOfVillainyResult(msg, { successes: 2 }, stubPlayer()), "rejected");
        assert.equal(actor.system.limit, 5, "Limit unchanged");
        assert.isFalse(game.messages.get(msg.id).flags.exalted2e.actOfVillainy.rolled, "still open");
      } finally {
        await deleteNewMessages(before);
      }
    });

    it("[CHAT-MVCARD-08] too many successes and a second resolve are rejected; the socket entry validates the payload", async () => {
      const actor = await createTempCharacter({ name: "Q-CB2AV3" });
      await actor.update({ "system.limit": 9 });
      const before = new Set(game.messages.map(m => m.id));
      const msg = await postVillainyCard(actor, { pool: 4 });
      try {
        assert.isFalse(await applyActOfVillainyResult(msg, { successes: 99 }, game.user), "99 successes is above the cap");
        assert.equal(actor.system.limit, 9, "Limit unchanged");

        assert.isFalse(await handleResolveActOfVillainyRequest({ messageId: msg.id, userId: game.user.id, successes: -1 }),
          "bad payload rejected");
        assert.isTrue(await handleResolveActOfVillainyRequest({ messageId: msg.id, userId: game.user.id, successes: 3 }),
          "socket entry resolves the card");
        assert.equal(actor.system.limit, 6);
        assert.isFalse(await applyActOfVillainyResult(msg, { successes: 3 }, game.user), "second resolve rejected");
        assert.equal(actor.system.limit, 6, "Limit lowered once");
      } finally {
        await deleteNewMessages(before);
      }
    });

    it("[CHAT-MVCARD-09] an actor owner who is not the author reverses the Greater Sign through the GM-side function", async () => {
      const before = new Set(game.messages.map(m => m.id));
      try {
        const { actor, item, msg } = await activateSign("Q-CB2GS1");
        await actor.update({ ownership: { default: OWNER() } });
        assert.isTrue(await applyGreaterSignReverse(msg, stubPlayer()), "accepted");

        const stored = document.createElement("div");
        stored.innerHTML = game.messages.get(msg.id).content;
        const btn = stored.querySelector(".btn-reverse-sign");
        assert.isTrue(btn.disabled, "stored button is disabled");
        assert.isTrue(btn.classList.contains("is-reversed"), "stored button has the reversed style");
        assert.isTrue(game.messages.get(msg.id).flags.exalted2e.signActivation.reversed, "flag says reversed");
        assert.isFalse(actor.items.get(item.id).system.active, "sign is inactive");
      } finally {
        await deleteNewMessages(before);
      }
    });

    it("[CHAT-MVCARD-10] a non-owner is rejected, and a second reverse is rejected", async () => {
      const before = new Set(game.messages.map(m => m.id));
      try {
        const { actor, item, msg } = await activateSign("Q-CB2GS2");
        assert.isFalse(await applyGreaterSignReverse(msg, stubPlayer()), "non-owner rejected");
        assert.isFalse(game.messages.get(msg.id).flags.exalted2e.signActivation.reversed, "still active");
        assert.isTrue(actor.items.get(item.id).system.active, "sign still active on the actor");

        assert.isTrue(await applyGreaterSignReverse(msg, game.user), "GM reverse works");
        assert.isFalse(await applyGreaterSignReverse(msg, game.user), "second reverse rejected");
      } finally {
        await deleteNewMessages(before);
      }
    });
  });
}
