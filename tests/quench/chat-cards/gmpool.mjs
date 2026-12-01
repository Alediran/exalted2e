// tests/quench/chat-cards/gmpool.mjs
// Moved out of tests/quench/sheets/chat-card-bugfix.mjs by the Quench reorganization (Phase 2).
// Each describe() block is an exported function. chat-cards/bugfix-batch.mjs calls them in the old order.
import { sweep, register } from "../_helpers/cleanup.mjs";
import { assertTestWorld } from "../_helpers/world.mjs";
import { createTempCharacter } from "../_helpers/actors.mjs";
import { applyGmPoolRoll, handleRecordGmPoolRollRequest, syncGmPoolButton, refreshGmPoolButtons } from "../../../module/hooks/chat-cards.mjs";
import { resolveUserActor } from "../../../module/helpers/targeting.mjs";
import { deleteNewMessages, TPL } from "../_helpers/chat-cards.mjs";

export function describeGmRollPool(context) {
  const { describe, it, assert, before, afterEach } = context;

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

    it("[CHAT-GMPOOL-01] applyGmPoolRoll writes one row and re-renders the card content", async () => {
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

    it("[CHAT-GMPOOL-02] a second roll by the same actor is rejected", async () => {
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

    it("[CHAT-GMPOOL-03] two actors rolling at the same time both keep their rows", async () => {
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

    it("[CHAT-GMPOOL-04] successes above two per die are rejected", async () => {
      const actor = await createTempCharacter({ name: "Q-CBGP4" });
      const msg = await postPoolCard();
      try {
        assert.isFalse(await applyGmPoolRoll(msg, { actorId: actor.id, successes: 999 }, game.user));
        assert.equal(poolOf(msg).rolls.length, 0);
      } finally {
        await msg.delete();
      }
    });

    // Fails if: handleRecordGmPoolRollRequest stops checking actor ownership of payload.userId (non-owner accepted, owner rejected, double roll or bad payload accepted)
    it("[CHAT-GMPOOL-05] the socket entry rejects a user who does not own the actor", async () => {
      // Own a throwaway Player user so the test does not depend on the world having one.
      const player = register(await User.create({ name: "Q-CBGP5-Player", role: CONST.USER_ROLES.PLAYER }));
      assert.isFalse(player.isGM, "stand-in user is not a GM");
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

    it("[CHAT-GMPOOL-06] the Roll button renders done for a viewer whose actor already rolled", async () => {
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
}

export function describeGmPoolButton(context) {
  const { describe, it, assert, before, afterEach } = context;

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

    it("[CHAT-GMPOOL-07] syncGmPoolButton shows done for the actor that rolled and open again for another actor", async () => {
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

    it("[CHAT-GMPOOL-08] refreshGmPoolButtons updates the cards that are in the DOM", async () => {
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
}
