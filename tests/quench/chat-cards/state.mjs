// tests/quench/chat-cards/state.mjs
// Moved out of tests/quench/sheets/chat-card-bugfix.mjs by the Quench reorganization (Phase 2).
// Each describe() block is an exported function. chat-cards/bugfix-batch.mjs calls them in the old order.
import { sweep } from "../_helpers/cleanup.mjs";
import { assertTestWorld } from "../_helpers/world.mjs";
import { createTempCharacter } from "../_helpers/actors.mjs";
import { setCardState, getCardState, cardActorKeyId, resolveCardActor } from "../../../module/helpers/card-state.mjs";
import { applyGmPoolRoll, _postStatusResistCard } from "../../../module/hooks/chat-cards.mjs";
import { deleteNewMessages, waitFor, placeUnlinkedToken, TPL } from "../_helpers/chat-cards.mjs";

export function describeCardState(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Card state", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    it("[CHAT-STATE-01] setCardState stores the flag and a re-render shows the button done", async () => {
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
}

export function describeUnlinkedTokens(context) {
  const { describe, it, assert, before, afterEach } = context;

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

    it("[CHAT-STATE-02] cardActorKeyId and resolveCardActor tell an unlinked token from its base actor", async () => {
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

    it("[CHAT-STATE-03] a status resist roll for a token stores state under the token id and hits the token actor", async () => {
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

    it("[CHAT-STATE-04] two tokens of one base actor each get their own GM pool row, and the token's own traits set the cap", async () => {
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
}
