// tests/quench/sheets/chat-card-bugfix.mjs
// In-Foundry checks for the chat-card bug-fix pass (spec §6 open bugs).
// Each task adds its own describe() block inside registerChatCardBugfix.
// sweep() does not delete chat messages: every test deletes the messages it
// creates (see the finally blocks).
import { sweep, cleanupOnAfter, register } from "../_helpers/cleanup.mjs";
import { assertTestWorld, getTestScene } from "../_helpers/world.mjs";
import { createTempCharacter } from "../_helpers/actors.mjs";
import { setCardState, getCardState, cardActorKeyId, resolveCardActor } from "../../../module/helpers/card-state.mjs";
import {
  applyGmPoolRoll, handleRecordGmPoolRollRequest, _postStatusResistCard,
  applyActOfVillainyResult, handleResolveActOfVillainyRequest, applyGreaterSignReverse,
  syncGmPoolButton, refreshGmPoolButtons,
} from "../../../module/hooks/chat-cards.mjs";
import { damageTypeInline }      from "../../../module/combat/affliction-math.mjs";
import { ExaltedRoll }           from "../../../module/rolls/exalted-roll.mjs";
import { resolveUserActor }      from "../../../module/helpers/targeting.mjs";

/** Delete every chat message created after `beforeIds` was taken. */
async function deleteNewMessages(beforeIds) {
  const ids = game.messages.filter(m => !beforeIds.has(m.id)).map(m => m.id);
  if (ids.length) await ChatMessage.deleteDocuments(ids);
}

async function waitFor(predicate, { timeoutMs = 8000, intervalMs = 50 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ok = await predicate();
    if (ok) return ok;
    await new Promise(r => setTimeout(r, intervalMs));
  }
  throw new Error(`waitFor: predicate never returned truthy within ${timeoutMs}ms`);
}

async function renderToElement(path, context) {
  const html = await foundry.applications.handlebars.renderTemplate(path, context);
  const div = document.createElement("div");
  div.innerHTML = html;
  return div;
}

/** Place an UNLINKED token for `actor` on the fixture scene. Auto-cleaned. */
async function placeUnlinkedToken(actor, { x = 100, y = 100 } = {}) {
  const scene = getTestScene();
  const proto = await actor.getTokenDocument({ x, y, name: actor.name });
  const data  = proto.toObject();
  data.actorLink = false;
  const [doc] = await scene.createEmbeddedDocuments("Token", [data]);
  register(doc);
  return doc;
}

const TPL = name => `systems/exalted2e/templates/chat/${name}.hbs`;

export function registerChatCardBugfix(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Card state", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    it("[CB-1] setCardState stores the flag and a re-render shows the button done", async () => {
      const msg = await ChatMessage.create({
        content: `<div class="ex2e-card"><button type="button" class="ex2e-btn q-cb1"
                  data-card-state="q-cb1" data-done-label="Done"><i class="fa-solid fa-dice"></i> Roll</button></div>`,
      });
      try {
        let el = await msg.renderHTML();
        assert.isFalse(el.querySelector(".q-cb1").disabled, "button starts enabled");
        await setCardState(msg, "q-cb1");
        assert.isTrue(getCardState(msg, "q-cb1"), "flag is set");
        el = await msg.renderHTML();
        const btn = el.querySelector(".q-cb1");
        assert.isTrue(btn.disabled, "button is disabled after re-render");
        assert.isTrue(btn.classList.contains("ex2e-btn--done"), "button has the done class");
        assert.include(btn.textContent, "Done", "done label replaces the text");
        assert.ok(btn.querySelector("i.fa-dice"), "icon is kept");
      } finally {
        await msg.delete();
      }
    });
  });

  describe("GM roll pool", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    /** Post a GM roll pool card exactly like GmRollPoolDialog does. */
    async function postPoolCard({ traits = ["strength"], difficulty = 2 } = {}) {
      const cardData = {
        description: "Q CB-GP pool", traits, traitLabels: traits, traitList: traits.join(" + "),
        difficulty, rolls: []
      };
      const content = await foundry.applications.handlebars.renderTemplate(TPL("gm-roll-pool-card"), cardData);
      return ChatMessage.create({
        content,
        flags:   { exalted2e: { gmRollPool: cardData } },
        speaker: ChatMessage.getSpeaker({ user: game.user })
      });
    }
    const poolOf = msg => game.messages.get(msg.id)?.flags?.exalted2e?.gmRollPool;

    it("[CB-GP-1] applyGmPoolRoll writes one row and re-renders the card content", async () => {
      const actor = await createTempCharacter({ name: "Q-CBGP1" });
      const msg = await postPoolCard();
      try {
        const ok = await applyGmPoolRoll(msg, { actorId: actor.id, successes: 1 }, game.user);
        assert.isTrue(ok, "roll accepted");
        const rec = poolOf(msg);
        assert.equal(rec.rolls.length, 1);
        assert.equal(rec.rolls[0].actorId, actor.id);
        assert.equal(rec.rolls[0].actorName, "Q-CBGP1");
        assert.isFalse(rec.rolls[0].pass, "1 success is below difficulty 2");
        const el = await game.messages.get(msg.id).renderHTML();
        const row = el.querySelector(".gm-roll-result");
        assert.equal(row?.querySelector(".roller-name")?.textContent, "Q-CBGP1", "content shows the row");
        assert.ok(row.classList.contains("failure"));
      } finally {
        await msg.delete();
      }
    });

    it("[CB-GP-2] a second roll by the same actor is rejected", async () => {
      const actor = await createTempCharacter({ name: "Q-CBGP2" });
      const msg = await postPoolCard();
      try {
        assert.isTrue(await applyGmPoolRoll(msg, { actorId: actor.id, successes: 2 }, game.user));
        assert.isFalse(await applyGmPoolRoll(msg, { actorId: actor.id, successes: 2 }, game.user), "second roll rejected");
        assert.equal(poolOf(msg).rolls.length, 1, "still one row");
      } finally {
        await msg.delete();
      }
    });

    it("[CB-GP-3] two actors rolling at the same time both keep their rows", async () => {
      const a = await createTempCharacter({ name: "Q-CBGP3-A" });
      const b = await createTempCharacter({ name: "Q-CBGP3-B" });
      const msg = await postPoolCard();
      try {
        const [okA, okB] = await Promise.all([
          applyGmPoolRoll(msg, { actorId: a.id, successes: 2 }, game.user),
          applyGmPoolRoll(msg, { actorId: b.id, successes: 0 }, game.user)
        ]);
        assert.isTrue(okA && okB, "both accepted");
        const ids = poolOf(msg).rolls.map(r => r.actorId).sort();
        assert.deepEqual(ids, [a.id, b.id].sort(), "no row was overwritten");
      } finally {
        await msg.delete();
      }
    });

    it("[CB-GP-4] successes above two per die are rejected", async () => {
      const actor = await createTempCharacter({ name: "Q-CBGP4" });
      const msg = await postPoolCard();
      try {
        assert.isFalse(await applyGmPoolRoll(msg, { actorId: actor.id, successes: 999 }, game.user));
        assert.equal(poolOf(msg).rolls.length, 0);
      } finally {
        await msg.delete();
      }
    });

    it("[CB-GP-5] the socket entry rejects a user who does not own the actor", async function () {
      const player = game.users.find(u => !u.isGM);
      if (!player) this.skip();
      const actor = await createTempCharacter({ name: "Q-CBGP5" });
      await actor.update({ "ownership.default": 0, [`ownership.${player.id}`]: 0 });
      const msg = await postPoolCard();
      try {
        const payload = { action: "recordGmPoolRoll", messageId: msg.id, actorId: actor.id, successes: 1, userId: player.id };
        assert.isFalse(await handleRecordGmPoolRollRequest(payload), "non-owner rejected");
        assert.equal(poolOf(msg).rolls.length, 0);
        await actor.update({ [`ownership.${player.id}`]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER });
        assert.isTrue(await handleRecordGmPoolRollRequest(payload), "owner accepted");
        assert.equal(poolOf(msg).rolls.length, 1);
        assert.isFalse(await handleRecordGmPoolRollRequest(payload), "owner cannot roll twice");
        assert.isFalse(await handleRecordGmPoolRollRequest({ ...payload, successes: "1" }), "bad payload rejected");
      } finally {
        await msg.delete();
      }
    });

    it("[CB-GP-6] the Roll button renders done for a viewer whose actor already rolled", async () => {
      const actor = await createTempCharacter({ name: "Q-CBGP6" });
      const prevCharacter = game.user.character?.id ?? null;
      await game.user.update({ character: actor.id });
      // A character change makes Foundry select a scene token (User#_onUpdate
      // calls canvas.tokens.cycleTokens), so release tokens after the update.
      canvas?.tokens?.releaseAll?.();
      const msg = await postPoolCard();
      try {
        assert.equal(resolveUserActor()?.id, actor.id, "the viewer resolves to the test actor");
        let el = await msg.renderHTML();
        let btn = el.querySelector(".btn-gm-pool-roll");
        assert.isFalse(btn.disabled, "enabled before the actor rolls");
        await applyGmPoolRoll(msg, { actorId: actor.id, successes: 1 }, game.user);
        el = await game.messages.get(msg.id).renderHTML();
        btn = el.querySelector(".btn-gm-pool-roll");
        assert.isTrue(btn.disabled, "disabled after the actor rolled");
        assert.ok(btn.classList.contains("ex2e-btn--done"), "done class");
        assert.include(btn.textContent, game.i18n.localize("EX2E.GmRollRolled"), "done label");
        assert.ok(btn.querySelector("i.fa-dice"), "icon kept");
      } finally {
        await msg.delete();
        await game.user.update({ character: prevCharacter });
        canvas?.tokens?.releaseAll?.();
      }
    });
  });

  describe("Resist and sensing cards", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    /** Post a status-resist card from the template, the same data _postStatusResistCard uses. */
    async function postResistCard(target, { status, resistPool, resistDice }) {
      const content = await foundry.applications.handlebars.renderTemplate(TPL("status-resist-card"), {
        targetActorId: target.id, targetName: target.name, attackerName: "Q CBRS Attacker",
        charmName: "Q CBRS Charm", status, resistPool, resistDice, onFail: "applyCrippling",
      });
      return ChatMessage.create({ content, speaker: ChatMessage.getSpeaker({ actor: target }) });
    }

    it("[CB-RS-1] status resist with 0 dice posts an auto-fail notice, applies the status, and stays done", async () => {
      const target = await createTempCharacter({ name: "Q-CBRS1-Target" });
      const before = new Set(game.messages.map(m => m.id));
      const status = "Q-CBRS1-Status";
      const msg = await postResistCard(target, { status, resistPool: "0", resistDice: 0 });
      try {
        let el = await msg.renderHTML();
        el.querySelector(".btn-roll-resist").click();

        await waitFor(() => target.effects.some(e => e.flags?.exalted2e?.charmStatus === status));
        const notice = await waitFor(() => game.messages.find(m =>
          !before.has(m.id) && m.id !== msg.id && m.content.includes(status)));
        assert.equal(notice.speaker.actor, target.id, "notice speaks as the target");
        assert.include(notice.content, target.name);

        const key = `resisted.${target.id}`;
        await waitFor(() => getCardState(msg, key));
        el = await msg.renderHTML();
        const btn = el.querySelector(".btn-roll-resist");
        assert.isTrue(btn.disabled, "button stays disabled after re-render");
        assert.isTrue(btn.classList.contains("ex2e-btn--done"));
        assert.include(btn.textContent, game.i18n.localize("EX2E.Rolled"));
      } finally {
        await deleteNewMessages(before);
      }
    });

    it("[CB-RS-2] a user who does not own the target gets a warning and nothing changes", async () => {
      const target = await createTempCharacter({ name: "Q-CBRS2-Target" });
      const before = new Set(game.messages.map(m => m.id));
      const status = "Q-CBRS2-Status";
      const msg = await postResistCard(target, { status, resistPool: "0", resistDice: 0 });
      // Simulate a non-owner: the GM owns every actor, so hide that on this instance.
      Object.defineProperty(target, "isOwner", { get: () => false, configurable: true });
      const origWarn = ui.notifications.warn;
      let warned = null;
      ui.notifications.warn = (text, ...rest) => { warned = text; return origWarn.call(ui.notifications, text, ...rest); };
      try {
        const el = await msg.renderHTML();
        const btn = el.querySelector(".btn-roll-resist");
        btn.click();
        await new Promise(r => setTimeout(r, 300));
        assert.equal(warned, game.i18n.localize("EX2E.NotOwner"), "warning toast shown");
        assert.isFalse(btn.disabled, "button stays enabled");
        assert.notOk(getCardState(msg, `resisted.${target.id}`), "no card state");
        assert.isFalse(target.effects.some(e => e.flags?.exalted2e?.charmStatus === status), "no status applied");
      } finally {
        ui.notifications.warn = origWarn;
        delete target.isOwner;
        await deleteNewMessages(before);
      }
    });

    it("[CB-RS-3] the status-resist card speaks as the target and shows the evaluated dice", async () => {
      const target = await createTempCharacter({ name: "Q-CBRS3-Target", sta: 3, res: 2 });
      const before = new Set(game.messages.map(m => m.id));
      try {
        await _postStatusResistCard({
          targetActorId: target.id, targetName: target.name, attackerName: "Q CBRS3 Attacker",
          charmName: "Q CBRS3 Charm", status: "Crippling",
          resistPool: "@sta + @resistance", onFail: "applyCrippling",
        });
        const msg = await waitFor(() => game.messages.find(m =>
          !before.has(m.id) && m.flags?.exalted2e?.statusResist?.charmName === "Q CBRS3 Charm"));
        assert.equal(msg.speaker.actor, target.id, "card speaks as the target");
        assert.equal(msg.flags.exalted2e.statusResist.resistDice, 5, "Stamina 3 + Resistance 2");

        const el = await msg.renderHTML();
        const row = [...el.querySelectorAll(".ex2e-card__kv")]
          .find(r => r.textContent.includes(game.i18n.localize("EX2E.ResistPool")));
        assert.ok(row, "resist pool row");
        assert.include(row.textContent, `5 ${game.i18n.localize("EX2E.Dice")}`);
        assert.notInclude(row.textContent, "@sta", "raw formula is not shown as text");
        assert.equal(el.querySelector(".btn-roll-resist").dataset.resistPool, "@sta + @resistance", "button keeps the formula");
      } finally {
        await deleteNewMessages(before);
      }
    });

    it("[CB-RS-4] Blasphemy Roll Sensing stays done after a re-render", async () => {
      const infernal = await createTempCharacter({ name: "Q-CBRS4-Infernal" });
      const before = new Set(game.messages.map(m => m.id));
      const origRollPool = ExaltedRoll.rollPool;
      ExaltedRoll.rollPool = async () => ({ successes: 0 });
      const content = await foundry.applications.handlebars.renderTemplate(TPL("blasphemy-alert"), {
        infernalName: infernal.name, essence: 3, charmName: "Q CBRS4 Charm", charmImg: "",
        sceneName: "", infernalId: infernal.id, difficulty: 7,
      });
      const msg = await ChatMessage.create({ content, whisper: [game.user.id] });
      try {
        let el = await msg.renderHTML();
        el.querySelector("[data-action='rollBlasphemySensing']").click();
        await waitFor(() => getCardState(msg, "sensing-rolled"));
        el = await msg.renderHTML();
        const btn = el.querySelector("[data-action='rollBlasphemySensing']");
        assert.isTrue(btn.disabled, "Roll Sensing stays disabled");
        assert.isTrue(btn.classList.contains("ex2e-btn--done"));
        assert.include(btn.textContent, game.i18n.localize("EX2E.Rolled"));
        assert.ok(btn.querySelector("i.fa-eye"), "icon is kept");
      } finally {
        ExaltedRoll.rollPool = origRollPool;
        await deleteNewMessages(before);
      }
    });

    it("[CB-RS-5] hazard resist stays done after a re-render and keeps the button", async () => {
      const actor = await createTempCharacter({ name: "Q-CBRS5-Hazard" });
      const before = new Set(game.messages.map(m => m.id));
      const origRoll = ExaltedRoll.rollAttributeAbility;
      ExaltedRoll.rollAttributeAbility = async () => ({ successes: 5 });
      const content = await foundry.applications.handlebars.renderTemplate(TPL("hazard-resistance"), {
        hazardName: "Q CBRS5 Lava", actorId: actor.id, regionId: "reg1", behaviorId: "beh1",
        damagePool: "4", traumaType: "lethal", traumaLine: "lethal", difficulty: 3,
      });
      const msg = await ChatMessage.create({ content, speaker: ChatMessage.getSpeaker({ actor }) });
      try {
        let el = await msg.renderHTML();
        el.querySelector("[data-action='rollHazardResistance']").click();
        const key = `resisted.${actor.id}`;
        await waitFor(() => getCardState(msg, key));
        const resisted = game.messages.find(m =>
          !before.has(m.id) && m.content.includes(game.i18n.localize("EX2E.HazardResisted")));
        assert.ok(resisted, "resisted line posted (5 successes vs difficulty 3)");

        el = await msg.renderHTML();
        const btn = el.querySelector("[data-action='rollHazardResistance']");
        assert.ok(btn, "button is still in the card (no DOM-only span)");
        assert.isTrue(btn.disabled, "button stays disabled");
        assert.isTrue(btn.classList.contains("ex2e-btn--done"));
        assert.include(btn.textContent, game.i18n.localize("EX2E.Rolled"));
        const { bashing, lethal, aggravated } = actor.system.health;
        assert.equal(bashing + lethal + aggravated, 0, "no damage on a resisted hazard");
      } finally {
        ExaltedRoll.rollAttributeAbility = origRoll;
        await deleteNewMessages(before);
      }
    });
  });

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

    it("[CB-MV-1] Exhaustion: the state flag keeps one side's button done after a re-render", async () => {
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

    it("[CB-MV-2] Exhaustion real path: one click rolls once, then the button stays done", async () => {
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

    it("[CB-MV-3] Mass combat failed rout: Health row shows post-damage health, rout section shows the reset", async () => {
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

    it("[CB-MV-4] Act of Villainy: resolving the roll lowers Limit and re-renders the card as Rolled", async () => {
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

    it("[CB-MV-5] Greater Sign: Reverse re-renders the stored content as reversed", async () => {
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

  describe("Spell, summon and manse cards", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    it("[CB-SS-1] spell soak reads a real character's derived soak", async () => {
      const { spellTargetSoak } = await import("../../../module/rolls/spell-attack-math.mjs");
      const actor = await createTempCharacter({ name: "Q-CBSS-Soak", sta: 3 });
      const sys = actor.system;
      const lethal = spellTargetSoak(actor, "lethal");
      assert.equal(lethal.soak, Math.max(0, sys.totalSoak?.lethal ?? 0), "lethal soak = totalSoak.lethal");
      assert.equal(lethal.hardness, sys.hardness ?? 0, "Hardness read from system.hardness");
      const noArmor = spellTargetSoak(actor, "lethal", { ignoresArmor: true });
      assert.equal(noArmor.soak, Math.max(0, (sys.totalSoak?.lethal ?? 0) - (sys.armorSoak?.lethal ?? 0)),
        "ignoresArmor drops armorSoak");
      assert.equal(spellTargetSoak(actor, "aggravated").hardness, 0, "aggravated ignores Hardness");
      assert.isAbove(spellTargetSoak(actor, "bashing").soak, 0, "a Stamina 3 character has bashing soak");
    });

    it("[CB-SS-2] spell attack card shows the post-soak pool, or the Hardness banner", async () => {
      const base = {
        actorName: "Q Sorcerer", spellName: "Q Bolt", pool: 8, successes: 5, isAoe: false,
        targetResults: [], targetName: "Q Guard", hit: true, hitDV: 2, damageTypeLabel: "Lethal",
      };
      const soaked = await renderToElement(TPL("spell-attack-result"), {
        ...base, rawDamage: 7, soak: 3, hardness: 0, postSoakPool: 4, hardnessStops: false, damageSuccesses: 2,
      });
      const poolRow = soaked.querySelector(".spell-attack-damage-pool");
      assert.ok(poolRow, "damage pool row present");
      assert.include(poolRow.textContent, "4d10");
      assert.include(poolRow.textContent, "7 − 3");
      assert.include(poolRow.textContent, game.i18n.localize("EX2E.Soak"));
      assert.include(soaked.textContent, "2 Lethal");

      const stopped = await renderToElement(TPL("spell-attack-result"), {
        ...base, rawDamage: 3, soak: 0, hardness: 5, postSoakPool: 0, hardnessStops: true, damageSuccesses: 0,
      });
      const banner = stopped.querySelector(".ex2e-card__banner--failure .ex2e-card__banner-text");
      assert.equal(banner?.textContent, game.i18n.localize("EX2E.HardnessStopsAttack"));
      assert.isNull(stopped.querySelector(".spell-attack-damage-pool"), "no damage pool row when Hardness stops it");
    });

    it("[CB-SS-3] demon summon: a botch renders a Botch banner, not Not Bound", async () => {
      const text = game.i18n.format("EX2E.DemonSummonResultBotched", { demon: "Q Vulthir" });
      const el = await renderToElement(TPL("demon-summon-result"), {
        actorName: "Q Caster", spellName: "Q Summon", demonName: "Q Vulthir", circleLabel: "First Circle",
        pool: 6, successes: 0, difficulty: 3, outcomeText: text,
        outcome: "botched", bound: false, botched: true,
      });
      const banner = el.querySelector(".ex2e-card__banner--botch");
      assert.ok(banner, "botch banner state");
      assert.equal(banner.querySelector(".ex2e-card__banner-text")?.textContent, game.i18n.localize("EX2E.CardBotch"));
      assert.equal(banner.querySelector(".ex2e-card__banner-detail")?.textContent, text);
      assert.include(text, "Q Vulthir", "lang key interpolates the demon name");
      assert.isNull(el.querySelector(".ex2e-card__banner--failure"), "no failure banner on a botch");
    });

    it("[CB-SS-4] demon summon: a plain failure still renders Not Bound", async () => {
      const el = await renderToElement(TPL("demon-summon-result"), {
        actorName: "Q Caster", spellName: "Q Summon", demonName: "Q Vulthir", circleLabel: "First Circle",
        pool: 6, successes: 1, difficulty: 3,
        outcomeText: game.i18n.localize("EX2E.DemonSummonResultFailed"),
        outcome: "failed", bound: false, botched: false,
      });
      const banner = el.querySelector(".ex2e-card__banner--failure .ex2e-card__banner-text");
      assert.equal(banner?.textContent, game.i18n.localize("EX2E.CardNotBound"));
      assert.isNull(el.querySelector(".ex2e-card__banner--botch"));
    });

    it("[CB-SS-5] manse card (real path): the subtitle names the manse and its owner", async () => {
      const before = new Set(game.messages.map(m => m.id));
      try {
        const actor = await createTempCharacter({ name: "Q-CBSS-Manse" });
        const [bg] = await actor.createEmbeddedDocuments("Item", [{ name: "Q CBSS Demesne", type: "background", system: { value: 1, backgroundType: "manse" } }]);
        const [manse] = await actor.createEmbeddedDocuments("Item", [{ name: "Q CBSS Jade Spire", type: "manse", system: { backgroundId: bg.id, fragility: 0, powers: [] } }]);
        const { applyManseDamage } = await import("../../../module/combat/manse-construction.mjs");
        // Rating 1, 50 damage -> one Power Failure card and one destroyed card (same setup as CC2-F-5).
        await applyManseDamage(manse, 50);
        const destroyedTitle = game.i18n.localize("EX2E.ManseDestroyedTitle");
        const msg = await waitFor(() => Array.from(game.messages.values())
          .find(m => m.speaker?.actor === actor.id && m.content.includes("manse-construction-card") && m.content.includes(destroyedTitle)));
        const card = await waitFor(() => document.querySelector(`[data-message-id="${msg.id}"] .ex2e-card`));
        assert.equal(card.querySelector(".ex2e-card__subtitle")?.textContent, `Q CBSS Jade Spire · ${actor.name}`);
        const failure = Array.from(game.messages.values()).find(m => m.speaker?.actor === actor.id
          && m.content.includes(game.i18n.localize("EX2E.MansePowerFailureTitle")));
        assert.ok(failure, "power failure card posted");
        assert.include(failure.content, "Q CBSS Jade Spire", "power failure card names the manse too");
      } finally {
        await deleteNewMessages(before);
      }
    });

    it("[CB-SS-6] manse card: without a subtitle it falls back to the actor name", async () => {
      const el = await renderToElement(TPL("manse-construction-card"), {
        actorName: "Q Builder", title: game.i18n.localize("EX2E.ManseRepairTitle"),
        lines: [game.i18n.localize("EX2E.ManseRepairFail")], warning: "",
      });
      assert.equal(el.querySelector(".ex2e-card__subtitle")?.textContent, "Q Builder");
    });
  });

  describe("Translated card text", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    /** Parse a message's stored HTML into a detached element. */
    function contentElement(msg) {
      const div = document.createElement("div");
      div.innerHTML = msg.content;
      return div;
    }

    it("[CB-TR-1] poison tick card shows the localized damage type", async () => {
      const { advanceAffliction } = await import("../../../module/combat/affliction.mjs");
      const actor = await createTempCharacter({ name: "Q-CBTR-Poison" });
      const [ae] = await actor.createEmbeddedDocuments("ActiveEffect", [{
        name: "Q CBTR Venom",
        transfer: false,
        flags: { exalted2e: { affliction: {
          kind: "poison", name: "Q CBTR Venom", damage: "0", damageType: "lethal",
          interval: "hour", duration: "1 hour", vector: "", remainingIntervals: 1,
        } } },
      }]);
      const before = new Set(game.messages.keys());
      try {
        await advanceAffliction(actor, ae.id);
        const msg = await waitFor(() =>
          game.messages.find(m => !before.has(m.id) && m.content.includes("affliction-card")));
        const text = contentElement(msg).textContent;
        // damage "0" makes net damage 0 whatever the resist roll is.
        const expected = game.i18n.format("EX2E.PoisonTickDamage",
          { damage: 0, type: damageTypeInline("lethal", game.i18n) });
        assert.include(text, expected, "tick line uses the lower-case EX2E.DamageLethal label");
        assert.notInclude(text, "EX2E.", "no raw lang key is shown");
      } finally {
        await deleteNewMessages(before);
      }
    });

    it("[CB-TR-2] demon summon card shows a localized binding duration", async () => {
      const { demonSummonFlow } = await import("../../../module/ui/demon-summon-flow.mjs");
      const DialogV2 = foundry.applications.api.DialogV2;

      const origPrompt = DialogV2.prompt;
      DialogV2.prompt = async () => ({ demonName: "Q Demon", circle: 2, bonusDice: 0 });
      cleanupOnAfter(() => { DialogV2.prompt = origPrompt; });

      // Circle 2 difficulty is 5; 5 successes = net 0 = "2 weeks".
      const hadOwnEvaluate = Object.hasOwn(ExaltedRoll.prototype, "evaluate");
      const origEvaluate   = ExaltedRoll.prototype.evaluate;
      ExaltedRoll.prototype.evaluate = async function () { return { successes: 5, botch: false }; };
      cleanupOnAfter(() => {
        if (hadOwnEvaluate) ExaltedRoll.prototype.evaluate = origEvaluate;
        else delete ExaltedRoll.prototype.evaluate;
      });

      const actor = await createTempCharacter({ name: "Q-CBTR-Demon" });
      const before = new Set(game.messages.keys());
      try {
        await demonSummonFlow(actor, { name: "Q Summon Demon" });
        const msg = await waitFor(() =>
          game.messages.find(m => !before.has(m.id) && m.content.includes("ex2e-demon-summon-card")));

        const duration = game.i18n.format("EX2E.SummonDurationWeeks", { count: 2 });
        const detail = contentElement(msg).querySelector(".ex2e-card__banner-detail")?.textContent;
        assert.equal(detail, game.i18n.format("EX2E.DemonSummonResultBound", { demon: "Q Demon", duration }));
      } finally {
        await deleteNewMessages(before);
      }
    });

    it("[CB-TR-3] ghost binding duration resolves through the lang keys", async () => {
      const { ghostBindingTerm, formatBindingDuration } = await import("../../../module/ui/summon-duration.mjs");
      for (const k of ["SummonDurationWeek", "SummonDurationWeeks", "SummonDurationMonth",
                       "SummonDurationMonths", "SummonDurationYear", "SummonDurationYears"]) {
        assert.ok(game.i18n.has(`EX2E.${k}`), `EX2E.${k} is loaded`);
      }
      const text = formatBindingDuration(ghostBindingTerm({ casterWp: 3, essence: 2 }), game.i18n);
      assert.equal(text, game.i18n.format("EX2E.SummonDurationWeeks", { count: 6 }));
      assert.notInclude(text, "EX2E.", "no raw key in the text");
    });

    it("[CB-TR-4] es.json translates the unit-action card keys", async () => {
      const load = async lang =>
        (await fetch(foundry.utils.getRoute(`systems/exalted2e/lang/${lang}.json`))).json();
      const [en, es] = await Promise.all([load("en"), load("es")]);
      const KEYS = ["ActionDisengage", "ActionSplitUnit", "ActionMergeUnits", "NewUnitMagnitude",
                    "ResultingMagnitude", "ChargeSuccess", "ChargeFail", "DisengageSuccess",
                    "DisengageFailed", "SplitSuccess", "SplitHesitates", "MergeSuccess", "MergeFail",
                    "AttackedSinceLastAction"];
      for (const k of KEYS) {
        assert.isString(es.EX2E[k], `es ${k}`);
        assert.notEqual(es.EX2E[k], en.EX2E[k], `es ${k} is translated`);
      }
    });

    it("[CB-TR-5] thaumaturgy card uses the language override and enriches links", async () => {
      const { rollProcedure } = await import("../../../module/rolls/thaumaturgy.mjs");
      const origRollPool = ExaltedRoll.rollPool;
      ExaltedRoll.rollPool = async () => ({ successes: 5, botch: false });
      cleanupOnAfter(() => { ExaltedRoll.rollPool = origRollPool; });

      const actor = await createTempCharacter({ name: "Q-CBTR-Thaum" });
      await actor.createEmbeddedDocuments("Item", [
        { name: "Q CBTR Art", type: "thaum-art", system: { artName: "Q CBTR Alchemy", degree: 3 } },
        { name: "Q CBTR Procedure", type: "procedure", system: {
          art: "Q CBTR Alchemy", minDegree: 1, attribute: "intelligence", difficulty: 1,
          castingTime: "one hour",
          description: "<p>Q default text</p>",
          descriptions: { [game.i18n.lang]: `<p>Q override text @UUID[${actor.uuid}]{Q Link}</p>` },
        } },
      ]);
      const proc = actor.items.find(i => i.type === "procedure");
      const before = new Set(game.messages.keys());
      try {
        await rollProcedure(actor, proc);
        const msg = await waitFor(() =>
          game.messages.find(m => !before.has(m.id) && m.content.includes("thaumaturgy-result")));

        const desc = contentElement(msg).querySelector(".ex2e-card__description");
        assert.ok(desc, "effect section is shown");
        assert.include(desc.textContent, "Q override text", "override for the current language");
        assert.notInclude(desc.textContent, "Q default text", "default is not used");
        assert.ok(desc.querySelector("a.content-link"), "@UUID link is enriched");
        assert.notInclude(desc.innerHTML, "@UUID[", "no raw enricher syntax");
      } finally {
        await deleteNewMessages(before);
      }
    });

    it("[CB-TR-6] resplendency card uses the language override and enriches links", async () => {
      const { activateResplendency } = await import("../../../module/combat/resplendency.mjs");
      const actor = await createTempCharacter({ name: "Q-CBTR-Respl" });
      await actor.update({ "system.exaltType": "sidereal", "system.caste": "journeys" });
      const [destiny] = await actor.createEmbeddedDocuments("Item", [{
        name: "Q CBTR Cover", type: "destiny",
        system: { destinyType: "resplendent", college: "the_captain", identity: "Captain",
                  endurance: { value: 5, max: 5 } },
      }]);
      const [resp] = await actor.createEmbeddedDocuments("Item", [{
        name: "Q CBTR Power", type: "resplendency",
        system: {
          college: "the_captain", enduranceCost: 1, paradoxDice: 0, keyword: "",
          isStatBonus: false, changes: [],
          description: "<p>Q default text</p>",
          descriptions: { [game.i18n.lang]: `<p>Q override text @UUID[${actor.uuid}]{Q Link}</p>` },
        },
      }]);
      const before = new Set(game.messages.keys());
      try {
        assert.equal(await activateResplendency(resp, destiny), true, "activation succeeded");
        const msg = await waitFor(() =>
          game.messages.find(m => !before.has(m.id) && m.content.includes("resplendency-card")));

        const desc = contentElement(msg).querySelector(".ex2e-card__description");
        assert.ok(desc, "description section is shown");
        assert.include(desc.textContent, "Q override text", "override for the current language");
        assert.notInclude(desc.textContent, "Q default text", "default is not used");
        assert.ok(desc.querySelector("a.content-link"), "@UUID link is enriched");
        assert.notInclude(desc.innerHTML, "@UUID[", "no raw enricher syntax");
      } finally {
        await deleteNewMessages(before);
      }
    });
  });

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

    it("[CB2-AV-1] an actor owner who is not the author resolves the card through the GM-side function", async () => {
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

    it("[CB2-AV-2] a user who does not own the actor is rejected and nothing changes", async () => {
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

    it("[CB2-AV-3] too many successes and a second resolve are rejected; the socket entry validates the payload", async () => {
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

    it("[CB2-GS-1] an actor owner who is not the author reverses the Greater Sign through the GM-side function", async () => {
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

    it("[CB2-GS-2] a non-owner is rejected, and a second reverse is rejected", async () => {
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

  describe("Unlinked tokens", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    async function postKeyPoolCard() {
      const cardData = {
        description: "Q CB2-KEY pool", traits: ["strength"], traitLabels: ["strength"], traitList: "strength",
        difficulty: 2, rolls: []
      };
      const content = await foundry.applications.handlebars.renderTemplate(TPL("gm-roll-pool-card"), cardData);
      return ChatMessage.create({
        content,
        flags:   { exalted2e: { gmRollPool: cardData } },
        speaker: ChatMessage.getSpeaker({ user: game.user })
      });
    }

    it("[CB2-KEY-1] cardActorKeyId and resolveCardActor tell an unlinked token from its base actor", async () => {
      const actor = await createTempCharacter({ name: "Q-CB2KEY1" });
      const tok   = await placeUnlinkedToken(actor);
      assert.isTrue(tok.actor.isToken, "token actor is synthetic");
      assert.equal(cardActorKeyId(actor), actor.id, "world actor keeps its id");
      assert.equal(cardActorKeyId(tok.actor), tok.id, "token actor uses the token id");
      assert.notEqual(tok.id, actor.id);
      assert.equal(resolveCardActor(actor.id)?.uuid, actor.uuid, "base id resolves to the world actor");
      assert.equal(resolveCardActor(tok.id)?.uuid, tok.actor.uuid, "token id resolves to the token actor");
      assert.isNull(resolveCardActor("zzzzzzzzzzzzzzzz"), "unknown id gives null");
    });

    it("[CB2-KEY-2] a status resist roll for a token stores state under the token id and hits the token actor", async () => {
      const actor = await createTempCharacter({ name: "Q-CB2KEY2" });
      const tok   = await placeUnlinkedToken(actor);
      const before = new Set(game.messages.map(m => m.id));
      const status = "Q-CB2KEY2-Status";
      try {
        await _postStatusResistCard({
          targetActorId: cardActorKeyId(tok.actor), targetName: tok.actor.name, attackerName: "Q CB2KEY2 Attacker",
          charmName: "Q CB2KEY2 Charm", status, resistPool: "0", onFail: "applyCrippling",
        });
        const msg = await waitFor(() => game.messages.contents.findLast(m => !before.has(m.id) && m.flags?.exalted2e?.statusResist));
        let el = await msg.renderHTML();
        const btn = el.querySelector(".btn-roll-resist");
        assert.equal(btn.dataset.cardState, `resisted.${tok.id}`, "button key uses the token id");
        btn.click();

        await waitFor(() => getCardState(game.messages.get(msg.id), `resisted.${tok.id}`));
        assert.notOk(getCardState(game.messages.get(msg.id), `resisted.${actor.id}`), "base actor key is not set");
        await waitFor(() => tok.actor.effects.some(e => e.flags?.exalted2e?.charmStatus === status));
        assert.isFalse(actor.effects.some(e => e.flags?.exalted2e?.charmStatus === status), "base actor got no status");

        el = await game.messages.get(msg.id).renderHTML();
        assert.isTrue(el.querySelector(".btn-roll-resist").disabled, "button stays done after re-render");
      } finally {
        await deleteNewMessages(before);
      }
    });

    it("[CB2-KEY-3] two tokens of one base actor each get their own GM pool row, and the token's own traits set the cap", async () => {
      const actor = await createTempCharacter({ name: "Q-CB2KEY3", str: 2 });
      const tokA  = await placeUnlinkedToken(actor, { x: 100, y: 100 });
      const tokB  = await placeUnlinkedToken(actor, { x: 200, y: 100 });
      await tokA.actor.update({ "system.attributes.strength.value": 5 });
      const before = new Set(game.messages.map(m => m.id));
      const msg = await postKeyPoolCard();
      const rows = () => game.messages.get(msg.id).flags.exalted2e.gmRollPool.rolls;
      try {
        // Token A has Strength 5, so 7 successes is legal. The base actor (Strength 2) caps at 4.
        assert.isTrue(await applyGmPoolRoll(msg, { actorId: tokA.id, successes: 7 }, game.user), "token A accepted");
        assert.isFalse(await applyGmPoolRoll(msg, { actorId: tokA.id, successes: 1 }, game.user), "token A cannot roll twice");
        assert.isTrue(await applyGmPoolRoll(msg, { actorId: tokB.id, successes: 3 }, game.user), "token B has its own row");
        assert.isFalse(await applyGmPoolRoll(msg, { actorId: tokB.id, successes: 7 }, game.user), "token B is capped by its own Strength");
        assert.deepEqual(rows().map(r => r.actorId).sort(), [tokA.id, tokB.id].sort(), "rows are keyed by token id");
      } finally {
        await deleteNewMessages(before);
      }
    });
  });

  describe("GM pool button follows the viewer", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    async function postBtnPoolCard() {
      const cardData = {
        description: "Q CB2-BTN pool", traits: ["strength"], traitLabels: ["strength"], traitList: "strength",
        difficulty: 2, rolls: []
      };
      const content = await foundry.applications.handlebars.renderTemplate(TPL("gm-roll-pool-card"), cardData);
      return ChatMessage.create({
        content,
        flags:   { exalted2e: { gmRollPool: cardData } },
        speaker: ChatMessage.getSpeaker({ user: game.user })
      });
    }

    it("[CB2-BTN-1] syncGmPoolButton shows done for the actor that rolled and open again for another actor", async () => {
      const a = await createTempCharacter({ name: "Q-CB2BTN1-A" });
      const b = await createTempCharacter({ name: "Q-CB2BTN1-B" });
      const before = new Set(game.messages.map(m => m.id));
      const msg = await postBtnPoolCard();
      try {
        assert.isTrue(await applyGmPoolRoll(msg, { actorId: a.id, successes: 1 }, game.user));
        const fresh = game.messages.get(msg.id);
        const el    = await fresh.renderHTML();
        const btn   = el.querySelector(".btn-gm-pool-roll");
        const openLabel = btn.textContent.trim();

        syncGmPoolButton(fresh, btn, a);
        assert.isTrue(btn.disabled, "disabled for the actor that rolled");
        assert.isTrue(btn.classList.contains("ex2e-btn--done"));
        assert.include(btn.textContent, game.i18n.localize("EX2E.GmRollRolled"));

        syncGmPoolButton(fresh, btn, b);
        assert.isFalse(btn.disabled, "enabled again for another actor");
        assert.isFalse(btn.classList.contains("ex2e-btn--done"));
        assert.equal(btn.textContent.trim(), openLabel, "original label is back");
        assert.ok(btn.querySelector("i.fa-dice"), "icon is back");

        syncGmPoolButton(fresh, btn, a);
        assert.isTrue(btn.disabled, "done again when the first actor is selected again");
      } finally {
        await deleteNewMessages(before);
      }
    });

    it("[CB2-BTN-2] refreshGmPoolButtons updates the cards that are in the DOM", async () => {
      const a = await createTempCharacter({ name: "Q-CB2BTN2-A" });
      const b = await createTempCharacter({ name: "Q-CB2BTN2-B" });
      const before = new Set(game.messages.map(m => m.id));
      const msg = await postBtnPoolCard();
      let el = null;
      try {
        assert.isTrue(await applyGmPoolRoll(msg, { actorId: a.id, successes: 1 }, game.user));
        el = await game.messages.get(msg.id).renderHTML();
        el.dataset.messageId ||= msg.id;
        document.body.append(el);
        const btn = el.querySelector(".btn-gm-pool-roll");

        refreshGmPoolButtons(a);
        assert.isTrue(btn.disabled, "done for the actor that rolled");
        refreshGmPoolButtons(b);
        assert.isFalse(btn.disabled, "open for the other actor");
        refreshGmPoolButtons(null);
        assert.isFalse(btn.disabled, "open with no actor");
      } finally {
        el?.remove();
        await deleteNewMessages(before);
      }
    });
  });

  describe("Sentence text", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    it("[CB2-LBL-1] the poison tick sentence uses a lower-case damage type in the current language", () => {
      const label  = game.i18n.localize("EX2E.DamageLethal");
      const inline = damageTypeInline("lethal", game.i18n);
      assert.equal(inline, label.toLocaleLowerCase(game.i18n.lang), "label is lower-cased");
      const line = game.i18n.format("EX2E.PoisonTickDamage", { damage: 3, type: inline });
      assert.include(line, inline, "sentence carries the lower-case type");
      assert.notInclude(line, label === inline ? "\u0000" : label, "sentence does not carry the capitalized label");
    });
  });

  describe("Crafting labels", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    it("[CB2-ART-1] the crafting dialog shows the short Rating label", async () => {
      const short = game.i18n.localize("EX2E.ArtifactRatingShort");
      assert.notEqual(short, "EX2E.ArtifactRatingShort", "key exists");
      assert.notEqual(short, game.i18n.localize("EX2E.ArtifactRating"), "short differs from the full label");
      const el = await renderToElement("systems/exalted2e/templates/dialog/artifact-crafting-dialog.hbs", {
        phase: "preroll", project: { name: "Q CB2 Project", rating: 3, material: "" },
      });
      const labels = [...el.querySelectorAll(".artifact-project-info .label")].map(n => n.textContent.trim());
      assert.include(labels, short, "dialog row uses the short label");
      assert.notInclude(labels, game.i18n.localize("EX2E.ArtifactRating"), "dialog row does not use the full label");
    });
  });

  // Later tasks add their describe() blocks here.
}
