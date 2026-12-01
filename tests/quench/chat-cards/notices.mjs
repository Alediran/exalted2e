// tests/quench/chat-cards/notices.mjs
// In-Foundry checks for the Phase 3 notices and inline cards (ids CC3-*).
// Each task adds its own describe() block above the marker at the bottom.
// sweep() does not delete chat messages: every test deletes the messages it
// creates (see the finally blocks).
import { sweep, register }         from "../_helpers/cleanup.mjs";
import { assertTestWorld, getTestScene } from "../_helpers/world.mjs";
import { createTempCharacter }     from "../_helpers/actors.mjs";
import { postNotice }              from "../../../module/helpers/notice-cards.mjs";
import { aimHandler }              from "../../../module/combat/multi-tick-aim.mjs";
import { rollBlasphemySensing }    from "../../../module/rolls/blasphemy.mjs";
import { sanctifyOathBinding }     from "../../../module/helpers/oath.mjs";
import { buildOathBotchHtml }      from "../../../module/helpers/inline-cards.mjs";
import { ExaltedRoll }             from "../../../module/rolls/exalted-roll.mjs";
import { waitFor, deleteNewMessages } from "../_helpers/wait.mjs";

/** Parse a message's stored content into a detached element. */
function parse(content) {
  const div = document.createElement("div");
  div.innerHTML = content;
  return div;
}

export function registerChatCardPhase3(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Notice helper (Phase 3)", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    it("[CHAT-NOTICE-01] postNotice posts a notice card that speaks as the actor", async () => {
      const actor  = await createTempCharacter({ name: "Q-CC3-1" });
      const before = new Set(game.messages.map(m => m.id));
      try {
        const msg  = await postNotice("trainingStarted", { actor: actor.name, charm: "Q Charm" }, { actor });
        const root = parse(msg.content).querySelector(".ex2e-card");
        assert.ok(root, "card shell");
        assert.ok(root.classList.contains("ex2e-card--notice"), "notice family");
        assert.equal(root.querySelector(".ex2e-card__title").textContent,
          game.i18n.localize("EX2E.NoticeTraining"));
        assert.include(root.querySelector(".ex2e-card__subtitle").textContent, "Q Charm");
        assert.equal(msg.speaker.actor, actor.id, "speaks as the actor");
      } finally {
        await deleteNewMessages(before);
      }
    });

    it("[CHAT-NOTICE-02] postNotice keeps the GM whisper and the message style", async () => {
      const actor  = await createTempCharacter({ name: "Q-CC3-2" });
      const before = new Set(game.messages.map(m => m.id));
      try {
        const gmIds = ChatMessage.getWhisperRecipients("GM").map(u => u.id);
        const msg = await postNotice("resistanceSpentWP", { name: actor.name, wp: 2, charm: "Q Compel" },
          { actor, whisper: gmIds, style: CONST.CHAT_MESSAGE_STYLES.OTHER });
        assert.isAbove(msg.whisper.length, 0, "whispered");
        assert.equal(msg.style, CONST.CHAT_MESSAGE_STYLES.OTHER, "style kept");
        const root = parse(msg.content).querySelector(".ex2e-card");
        assert.ok(root.classList.contains("ex2e-card--gm"), "gm family");
        assert.ok(root.querySelector(".ex2e-card__gm"), "GM badge");
      } finally {
        await deleteNewMessages(before);
      }
    });
  });

  describe("Combat and hazard notices (Phase 3)", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    it("[CHAT-NOTICE-03] Aim fully banked posts a notice card naming both actors, once", async () => {
      const aimer  = await createTempCharacter({ name: "Q-CC3-3-Aimer" });
      const target = await createTempCharacter({ name: "Q-CC3-3-Target" });
      const before = new Set(game.messages.map(m => m.id));
      try {
        const combatant = { actor: aimer, name: aimer.name };
        // A later cycle (cycleCount 2) must stay silent.
        await aimHandler.onComplete(combatant, { cycleCount: 2, state: { targetActorId: target.id } }, null);
        assert.equal(game.messages.filter(m => !before.has(m.id)).length, 0, "no card for a covering tick");

        await aimHandler.onComplete(combatant, { cycleCount: 1, state: { targetActorId: target.id } }, null);
        const msg = await waitFor(() => game.messages.find(m => !before.has(m.id)));
        const root = parse(msg.content).querySelector(".ex2e-card");
        assert.ok(root?.classList.contains("ex2e-card--notice"), "notice card");
        const sub = root.querySelector(".ex2e-card__subtitle").textContent;
        assert.include(sub, aimer.name);
        assert.include(sub, target.name);
        assert.equal(msg.speaker.actor, aimer.id);
      } finally {
        await deleteNewMessages(before);
      }
    });

    it("[CHAT-NOTICE-04] hazard notices are combat cards; a 0-hit damage notice posts nothing", async () => {
      const actor  = await createTempCharacter({ name: "Q-CC3-4" });
      const before = new Set(game.messages.map(m => m.id));
      try {
        assert.isNull(await postNotice("hazardDamage",
          { actor: actor.name, hits: 0, traumaType: "lethal", hazard: "Q Lava" }, { actor }));
        assert.equal(game.messages.filter(m => !before.has(m.id)).length, 0, "nothing posted at 0 hits");

        const dmg = await postNotice("hazardDamage",
          { actor: actor.name, hits: 3, traumaType: "lethal", hazard: "Q Lava" }, { actor });
        const root = parse(dmg.content).querySelector(".ex2e-card");
        assert.ok(root.classList.contains("ex2e-card--combat"), "combat family");
        assert.include(root.querySelector(".ex2e-card__subtitle").textContent, "Q Lava");

        const immune = await postNotice("hazardImmune", { actor: actor.name, hazard: "Q Lava" }, { actor });
        assert.include(parse(immune.content).textContent, game.i18n.localize("EX2E.HazardImmune"));
      } finally {
        await deleteNewMessages(before);
      }
    });
  });

  describe("Charm, anima, training and resplendent notices (Phase 3)", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    it("[CHAT-NOTICE-05] Illusion notices carry a success / failure banner", async () => {
      const actor  = await createTempCharacter({ name: "Q-CC3-5" });
      const before = new Set(game.messages.map(m => m.id));
      try {
        const won  = await postNotice("illusionDisbelieved", { charm: "Q Veil" }, { actor });
        const lost = await postNotice("illusionHolds", {}, { actor });
        const wonRoot  = parse(won.content);
        const lostRoot = parse(lost.content);
        assert.ok(wonRoot.querySelector(".ex2e-card__banner--success"), "success banner");
        assert.include(wonRoot.querySelector(".ex2e-card__subtitle").textContent, "Q Veil");
        assert.ok(lostRoot.querySelector(".ex2e-card__banner--failure"), "failure banner");
      } finally {
        await deleteNewMessages(before);
      }
    });

    it("[CHAT-NOTICE-06] anima, training and resplendent notices use the right family", async () => {
      const actor  = await createTempCharacter({ name: "Q-CC3-6" });
      const before = new Set(game.messages.map(m => m.id));
      try {
        const cases = [
          ["animaPowerActivated",   { name: actor.name, power: "Q Halo" }, "anima"],
          ["animaPowerDeactivated", { name: actor.name, power: "Q Halo" }, "anima"],
          ["trainingCompleted",     { actor: actor.name, charm: "Q Wall" }, "notice"],
          ["resplendentDon",        { actor: actor.name, identity: "Q Judge", college: "Journeys" }, "charm"],
          ["resplendentShuck",      { actor: actor.name, identity: "Q Judge" }, "charm"],
          ["resplendentEnded",      { identity: "Q Judge" }, "charm"],
        ];
        for (const [kind, params, family] of cases) {
          const msg  = await postNotice(kind, params, { actor });
          const root = parse(msg.content).querySelector(".ex2e-card");
          assert.ok(root.classList.contains(`ex2e-card--${family}`), `${kind} is ${family}`);
          assert.ok(root.querySelector(".ex2e-card__title").textContent.length > 0, `${kind} has a title`);
        }
      } finally {
        await deleteNewMessages(before);
      }
    });
  });

  describe("GM, Circle, Blasphemy and Shaping notices (Phase 3)", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    it("[CHAT-NOTICE-07] GM notices show the GM badge", async () => {
      const actor  = await createTempCharacter({ name: "Q-CC3-7" });
      const before = new Set(game.messages.map(m => m.id));
      try {
        for (const [kind, params] of [
          ["patternBite", {}],
          ["gremlinConverted", { name: actor.name }],
        ]) {
          const msg  = await postNotice(kind, params, { actor });
          const root = parse(msg.content).querySelector(".ex2e-card");
          assert.ok(root.classList.contains("ex2e-card--gm"), `${kind} gm family`);
          assert.ok(root.querySelector(".ex2e-card__gm"), `${kind} GM badge`);
        }
      } finally {
        await deleteNewMessages(before);
      }
    });

    it("[CHAT-NOTICE-08] Circle XP notice puts the XP sentence and the names in the subtitle, with no speaker actor", async () => {
      const before = new Set(game.messages.map(m => m.id));
      try {
        const msg = await postNotice("circleXpAwarded",
          { xp: 4, note: "Q session", names: "Q-One, Q-Two" },
          { style: CONST.CHAT_MESSAGE_STYLES.OTHER });
        const sub = parse(msg.content).querySelector(".ex2e-card__subtitle").textContent;
        assert.include(sub, "4");
        assert.include(sub, "Q session");
        assert.include(sub, "Q-One, Q-Two");
        assert.notOk(msg.speaker.actor, "no actor speaker");
        assert.equal(msg.style, CONST.CHAT_MESSAGE_STYLES.OTHER);
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: rollBlasphemySensing stops posting the GM-family "no Celestials" notice (or its subtitle) when the scene has no Celestial characters
    it("[CHAT-NOTICE-09] Blasphemy sensing with no Celestials in the scene posts a GM-family notice", async function () {
      // rollBlasphemySensing reads canvas.scene, which in the test world is the
      // fixture scene; pin the check to that scene so unrelated scenes cannot
      // trigger the skip.
      const fixture = getTestScene();
      assert.equal(canvas.scene?.id, fixture.id, "the Quench Fixture scene is the viewed scene");
      const celestials = (fixture.tokens?.contents ?? [])
        .map(t => t.actor)
        .filter(a => a?.type === "character"
          && ["solar", "lunar", "sidereal", "abyssal"].includes(a.system?.exaltType));
      if (celestials.length) return this.skip();
      const before = new Set(game.messages.map(m => m.id));
      try {
        await rollBlasphemySensing("none", 3);
        const msg = await waitFor(() => game.messages.find(m => !before.has(m.id)));
        const root = parse(msg.content).querySelector(".ex2e-card");
        assert.ok(root?.classList.contains("ex2e-card--gm"), "gm family card");
        assert.include(root.querySelector(".ex2e-card__subtitle").textContent,
          game.i18n.localize("EX2E.BlasphemyNoCelestials"));
      } finally {
        await deleteNewMessages(before);
      }
    });

    it("[CHAT-NOTICE-10] Shaping interrupted names the spell and the interrupter in a sorcery card", async () => {
      const actor  = await createTempCharacter({ name: "Q-CC3-10" });
      const before = new Set(game.messages.map(m => m.id));
      try {
        const msg = await postNotice("shapingInterruptedBy",
          { name: "Q Emerald Knight", spell: "Q Fireball" },
          { actor, style: CONST.CHAT_MESSAGE_STYLES.OTHER });
        const root = parse(msg.content).querySelector(".ex2e-card");
        assert.ok(root.classList.contains("ex2e-card--sorcery"));
        const sub = root.querySelector(".ex2e-card__subtitle").textContent;
        assert.include(sub, "Q Emerald Knight");
        assert.include(sub, "Q Fireball");
      } finally {
        await deleteNewMessages(before);
      }
    });
  });

  describe("Oath cards (Phase 3)", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    it("[CHAT-NOTICE-11] sanctifying an oath posts a card and keeps the oathBinding flag", async () => {
      const eclipse = await createTempCharacter({ name: "Q-CC3-11-Eclipse" });
      await eclipse.update({
        "system.exaltType":              "solar",
        "system.caste":                  "eclipse",
        "system.essence.value":          3,
        "system.motes.peripheral.value": 33,
        "system.motes.peripheral.max":   33,
        "system.willpower.value":        5,
        "system.willpower.max":          5,
      });
      const target = await createTempCharacter({ name: "Q-CC3-11-Target" });
      const before = new Set(game.messages.map(m => m.id));
      try {
        assert.isTrue(await sanctifyOathBinding(eclipse, [target], "never lie"));
        const msg = await waitFor(() => game.messages.find(m =>
          !before.has(m.id) && m.flags?.exalted2e?.oathBinding));
        const root = parse(msg.content).querySelector(".ex2e-card");
        assert.ok(root, "card shell");
        assert.ok(root.classList.contains("ex2e-card--charm"));
        assert.include(root.textContent, eclipse.name);
        assert.include(root.textContent, target.name);
        assert.include(root.textContent, "never lie");
        assert.equal(msg.flags.exalted2e.oathBinding.eclipseId, eclipse.id);
        assert.deepEqual(msg.flags.exalted2e.oathBinding.targetIds, [target.id]);
        assert.equal(msg.flags.exalted2e.oathBinding.essence, 3);
        assert.equal(msg.flags.exalted2e.oathBinding.description, "never lie");
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: the GM "Oath Botch" button handler in the renderChatMessageHTML hook stops posting the botch card or stops writing the oathBotchApplied flag (actorId/bindingEssence/description)
    it("[CHAT-NOTICE-12] the oath botch card has the shell, the old hook class and the botch banner", async () => {
      assert.isTrue(game.user.isGM, "the oath botch button is GM-only");
      const actor  = await createTempCharacter({ name: "Q-CC3-12" });
      await actor.createEmbeddedDocuments("ActiveEffect", [{
        name: "Q oath", flags: { exalted2e: { oathBotch: { bindingEssence: 2, description: "never lie" } } },
      }]);
      const before = new Set(game.messages.map(m => m.id));
      try {
        // A roll message from the oath-bound actor: the production render hook
        // adds the "Oath Botch (N)" button to it; clicking it posts the card.
        const roll = await new Roll("1d10").evaluate();
        const rollMsg = await roll.toMessage({ speaker: ChatMessage.getSpeaker({ actor }) });
        const el = document.createElement("li");
        el.innerHTML = `<div class="message-content"></div>`;
        Hooks.callAll("renderChatMessageHTML", rollMsg, el);
        const btn = el.querySelector(".btn-oath-botch");
        assert.ok(btn, "production hook injected the Oath Botch button");
        btn.click();
        const msg = await waitFor(() => game.messages.find(m =>
          !before.has(m.id) && m.flags?.exalted2e?.oathBotchApplied));
        assert.equal(msg.flags.exalted2e.oathBotchApplied.actorId, actor.id);
        assert.equal(msg.flags.exalted2e.oathBotchApplied.description, "never lie");
        const root = parse(msg.content).querySelector(".ex2e-card");
        assert.ok(root.classList.contains("ex2e-oath-botch-card"), "old hook class kept");
        assert.ok(root.querySelector(".ex2e-card__banner--botch"), "botch banner");
        assert.include(root.textContent, actor.name);
        assert.equal(msg.flags.exalted2e.oathBotchApplied.bindingEssence, 2);
      } finally {
        await deleteNewMessages(before);
      }
    });
  });

  describe("NPC cards (Phase 3)", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    it("[CHAT-NOTICE-13] NPC quick attack posts a combat card and keeps the roll, sound and npcAttack flag", async () => {
      const npc = register(await Actor.create({
        name: "Q-CC3-13-NPC", type: "npc",
        system: { attacks: [{ name: "Q Claw", pool: 40, damage: "3L" }] },
      }));
      const target = await createTempCharacter({ name: "Q-CC3-13-Target" });
      const before = new Set(game.messages.map(m => m.id));
      try {
        const msg = await ExaltedRoll.rollNpcAttack(npc, 0, { explicitTargetActor: target });
        assert.ok(msg, "a chat message was posted");
        const root = parse(msg.content).querySelector(".ex2e-card");
        assert.ok(root.classList.contains("ex2e-card--combat"), "combat family");
        assert.ok(root.classList.contains("ex2e-npc-attack-card"), "own hook class");
        assert.notOk(root.classList.contains("ex2e-attack-card"), "attack-card handlers must not bind");
        assert.ok(root.querySelector(".ex2e-card__banner--success"), "40 dice hit: success banner");
        assert.include(root.textContent, "Q Claw");
        assert.include(root.textContent, target.name);
        assert.notInclude(msg.content, "undefined");
        assert.notInclude(msg.content, "style=", "no inline colours");
        assert.equal(msg.rolls.length, 1, "roll kept");
        assert.equal(msg.rolls[0].terms[0].results.length, 40, "40 dice were rolled (pool not collapsed to 1)");
        assert.equal(msg.sound, CONFIG.sounds.dice, "dice sound kept");
        const flag = msg.flags.exalted2e.npcAttack;
        assert.equal(flag.actorId, npc.id);
        assert.equal(flag.attackIndex, 0);
        assert.equal(flag.targetId, target.id);
        assert.isTrue(flag.hit);
      } finally {
        await deleteNewMessages(before);
      }
    });

    it("[CHAT-NOTICE-14] sending an item from the NPC sheet posts an item card and keeps the flags", async () => {
      const { NpcSheet } = await import("../../../module/sheets/actor/npc-sheet.mjs");
      const npc = register(await Actor.create({ name: "Q-CC3-14-NPC", type: "npc" }));
      const [item] = await npc.createEmbeddedDocuments("Item", [{
        name: "Q Fiery Fist", type: "charm", system: { description: "<p>Q long text</p>" },
      }]);
      const before = new Set(game.messages.map(m => m.id));
      try {
        // Same call the sheet's data-action makes; the row only needs data-item-id.
        const row = document.createElement("div");
        row.dataset.itemId = item.id;
        const btn = document.createElement("button");
        row.append(btn);
        await NpcSheet.DEFAULT_OPTIONS.actions.sendItemToChat.call(npc.sheet, new Event("click"), btn);

        const msg = await waitFor(() => game.messages.find(m =>
          !before.has(m.id) && m.flags?.exalted2e?.itemId === item.id));
        assert.equal(msg.flags.exalted2e.actorId, npc.id);
        const root = parse(msg.content).querySelector(".ex2e-card");
        assert.ok(root.classList.contains("ex2e-card--charm"), "charm family");
        assert.ok(root.classList.contains("ex2e-item-card"), "old hook class kept");
        assert.equal(root.querySelector(".ex2e-card__title").textContent, "Q Fiery Fist");
        assert.include(root.textContent, "Q long text");
        assert.include(root.querySelector(".ex2e-card__subtitle").textContent, npc.name);
      } finally {
        await deleteNewMessages(before);
      }
    });
  });

  describe("Mass combat and area resist cards (Phase 3)", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    it("[CHAT-NOTICE-15] the mass combat action card has a combat card, the old hook class and the roll banner", async () => {
      const { MassCombatActionDialog } = await import("../../../module/apps/mass-combat-action-dialog.mjs");
      const unit = register(await Actor.create({ name: "Q-CC3-15-Unit", type: "npc" }));
      const before = new Set(game.messages.map(m => m.id));
      try {
        // Same shape the dialog uses; the method only reads these two fields.
        const fake = { _unitActor: unit, _rollResult: { success: true, successes: 4, diff: 3 } };
        await MassCombatActionDialog.prototype._postActionChatCard.call(
          fake, { key: "close-attack", labelKey: "EX2E.ActionAttackClose" }, null);
        const msg  = await waitFor(() => game.messages.find(m => !before.has(m.id)));
        const root = parse(msg.content).querySelector(".ex2e-card");
        assert.ok(root.classList.contains("ex2e-card--combat"));
        assert.ok(root.classList.contains("mass-combat-action-card"), "old hook class kept");
        assert.ok(root.querySelector(".ex2e-card__banner--success"));
        assert.include(root.textContent, unit.name);
        assert.include(root.textContent, game.i18n.localize("EX2E.ActionAttackClose"));
        assert.equal(msg.speaker.actor, unit.id);
      } finally {
        await deleteNewMessages(before);
      }
    });

    it("[CHAT-NOTICE-16] an area resist roll posts a shell card with a banner, the roll and the dice sound", async () => {
      const attacker = await createTempCharacter({ name: "Q-CC3-16-Atk" });
      const alpha    = await createTempCharacter({ name: "Q-CC3-16-Alpha" });
      const before   = new Set(game.messages.map(m => m.id));
      const tpl = "systems/exalted2e/templates/chat/attack-result.hbs";
      try {
        const areaAttack = {
          actorId: attacker.id, actorName: attacker.name, weaponName: "Q Blast",
          dice: [], pool: 4, rawDamage: 3, damageType: "bashing", moteCost: 0,
          isAreaAttack: true, regionId: "none", areaShape: "circle",
          areaTargets: [{ id: alpha.id, name: alpha.name }],
          areaResist: { pool: "stamina+resistance", difficulty: 1, effect: "halve" },
          attackCharms: [],
        };
        const msg = await ChatMessage.create({
          speaker: ChatMessage.getSpeaker({ actor: attacker }),
          content: await foundry.applications.handlebars.renderTemplate(tpl, areaAttack),
          flags:   { exalted2e: { attack: areaAttack } },
        });
        const btn = await waitFor(() => document.querySelector(
          `[data-message-id="${msg.id}"] .area-target-row[data-target-id="${alpha.id}"] .btn-roll-area-resist`));
        btn.click();
        const resist = await waitFor(() => game.messages.find(m =>
          !before.has(m.id) && m.id !== msg.id && m.speaker?.actor === alpha.id && m.rolls?.length));
        const root = parse(resist.content).querySelector(".ex2e-card");
        assert.ok(root, "card shell");
        assert.ok(root.classList.contains("ex2e-card--combat"));
        assert.notOk(resist.content.includes("ex2e-roll-card"), "old generic class gone");
        assert.ok(root.querySelector(".ex2e-card__banner"), "result banner");
        assert.equal(root.querySelector(".ex2e-card__title").textContent, alpha.name);
        assert.equal(resist.rolls.length, 1, "roll kept");
        assert.equal(resist.sound, CONFIG.sounds.dice, "dice sound kept");
      } finally {
        await deleteNewMessages(before);
      }
    });
  });

  // Later tasks add their describe() blocks here.
}
