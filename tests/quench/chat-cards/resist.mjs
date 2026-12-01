// tests/quench/chat-cards/resist.mjs
// Moved out of tests/quench/sheets/chat-card-bugfix.mjs by the Quench reorganization (Phase 2).
// Each describe() block is an exported function. chat-cards/bugfix-batch.mjs calls them in the old order.
import { sweep } from "../_helpers/cleanup.mjs";
import { assertTestWorld } from "../_helpers/world.mjs";
import { createTempCharacter } from "../_helpers/actors.mjs";
import { getCardState } from "../../../module/helpers/card-state.mjs";
import { _postStatusResistCard } from "../../../module/hooks/chat-cards.mjs";
import { ExaltedRoll } from "../../../module/rolls/exalted-roll.mjs";
import { deleteNewMessages, waitFor, TPL } from "../_helpers/chat-cards.mjs";

export function describeResistCards(context) {
  const { describe, it, assert, before, afterEach } = context;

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

    it("[CHAT-RESIST-01] status resist with 0 dice posts an auto-fail notice, applies the status, and stays done", async () => {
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

    it("[CHAT-RESIST-02] a user who does not own the target gets a warning and nothing changes", async () => {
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

    it("[CHAT-RESIST-03] the status-resist card speaks as the target and shows the evaluated dice", async () => {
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

    it("[CHAT-RESIST-04] Blasphemy Roll Sensing stays done after a re-render", async () => {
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

    it("[CHAT-RESIST-05] hazard resist stays done after a re-render and keeps the button", async () => {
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
}
