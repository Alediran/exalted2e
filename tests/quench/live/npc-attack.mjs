// tests/quench/live/npc-attack.mjs
// Ephemeral NPC quick attack and Oath botch result toasts (Phase 15, batch A). Real entry points:
// ExaltedRoll.rollNpcAttack, and the production renderChatMessageHTML hook that injects the GM's
// Oath Botch button into a roll card. With the setting on there is a log entry and no flagged card.
import { assertTestWorld }       from "../_helpers/world.mjs";
import { sweep, register }       from "../_helpers/cleanup.mjs";
import { createTempCharacter }   from "../_helpers/actors.mjs";
import { stubUserTargets }       from "../_helpers/rolls.mjs";
import { waitFor }               from "../_helpers/wait.mjs";
import { ExaltedRoll }           from "../../../module/rolls/exalted-roll.mjs";

const live = () => game.exalted2e.live;
const closeLog = () => foundry.applications.instances.get("ex2e-live-log")?.close();
const logEntries = type => live().log.entries().filter(e => e.type === type);
const messageIds = () => new Set(game.messages.contents.map(m => m.id));
const newMessages = before => game.messages.contents.filter(m => !before.has(m.id));

async function withSetting(value, fn) {
  const prev = game.settings.get("exalted2e", "ephemeralUi");
  await game.settings.set("exalted2e", "ephemeralUi", value);
  try { return await fn(); }
  finally {
    await closeLog();
    await game.settings.set("exalted2e", "ephemeralUi", prev);
  }
}

async function makeNpc(name) {
  return register(await Actor.create({
    name, type: "npc", system: { attacks: [{ name: "Q Claw", pool: 40, damage: "3L" }] },
  }));
}

/** An oath-bound actor and a roll message from it; the production hook adds the Oath Botch button. */
async function oathButton(name) {
  const actor = await createTempCharacter({ name });
  await actor.createEmbeddedDocuments("ActiveEffect", [{
    name: "Q oath", flags: { exalted2e: { oathBotch: { bindingEssence: 2, description: "never lie" } } },
  }]);
  const roll = await new Roll("1d10").evaluate();
  const rollMsg = await roll.toMessage({ speaker: ChatMessage.getSpeaker({ actor }) });
  const el = document.createElement("li");
  el.innerHTML = `<div class="message-content"></div>`;
  Hooks.callAll("renderChatMessageHTML", rollMsg, el);
  return { actor, btn: el.querySelector(".btn-oath-botch") };
}

export function registerLiveNpcAttack(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Live NPC quick attack and Oath botch toasts", () => {
    before(() => assertTestWorld());
    afterEach(async () => { live().resetForTests?.(); await closeLog(); await sweep(); });

    // Fails if: with the setting on the NPC quick attack still posts a card, returns a message, or logs no npc.attack entry.
    it("[LIVE-NPCATK-01] NPC quick attack, setting on: logs npc.attack, posts no npcAttack card and returns null", async function () {
      await withSetting(true, async () => {
        const npc = await makeNpc("LiveNA1");
        const target = await createTempCharacter({ name: "LiveNA1T" });
        stubUserTargets([target]);
        const before = messageIds();
        const result = await ExaltedRoll.rollNpcAttack(npc, 0);
        assert.isNull(result, "returns null when ephemeral");
        await waitFor(() => logEntries("npc.attack").length === 1);
        assert.equal(logEntries("npc.attack")[0].title, "Q Claw");
        assert.equal(newMessages(before).filter(m => m.flags?.exalted2e?.npcAttack).length, 0, "no npcAttack card");
      });
    });

    // Fails if: with the setting off the NPC quick attack stops posting its card with the npcAttack flag.
    it("[LIVE-NPCATK-02] NPC quick attack, setting off: the card posts with the npcAttack flag and nothing is logged", async function () {
      await withSetting(false, async () => {
        const npc = await makeNpc("LiveNA2");
        const target = await createTempCharacter({ name: "LiveNA2T" });
        stubUserTargets([target]);
        const msg = await ExaltedRoll.rollNpcAttack(npc, 0);
        assert.ok(msg?.flags?.exalted2e?.npcAttack, "card with the flag");
        assert.equal(logEntries("npc.attack").length, 0, "no log entry");
      });
    });

    // Fails if: with the setting on the Oath Botch button still posts the oathBotchApplied card or logs no oath.botch entry.
    it("[LIVE-NPCATK-03] Oath botch, setting on: the button logs oath.botch and posts no oathBotchApplied card", async function () {
      assert.isTrue(game.user.isGM, "the oath botch button is GM-only");
      await withSetting(true, async () => {
        const { actor, btn } = await oathButton("LiveNA3");
        assert.ok(btn, "the hook injected the Oath Botch button");
        const before = messageIds();
        btn.click();
        await waitFor(() => logEntries("oath.botch").length === 1);
        assert.equal(logEntries("oath.botch")[0].title, game.i18n.localize("EX2E.OathBotchCardTitle"));
        assert.equal(newMessages(before).filter(m => m.flags?.exalted2e?.oathBotchApplied).length, 0, "no card");
        assert.ok(actor.id);
      });
    });

    // Fails if: with the setting off the Oath Botch button stops posting its card.
    it("[LIVE-NPCATK-04] Oath botch, setting off: the card posts with the oathBotchApplied flag", async function () {
      assert.isTrue(game.user.isGM, "the oath botch button is GM-only");
      await withSetting(false, async () => {
        const { btn } = await oathButton("LiveNA4");
        const before = messageIds();
        btn.click();
        const msg = await waitFor(() => newMessages(before).find(m => m.flags?.exalted2e?.oathBotchApplied));
        assert.equal(msg.flags.exalted2e.oathBotchApplied.bindingEssence, 2);
        assert.equal(logEntries("oath.botch").length, 0, "no log entry");
      });
    });
  });
}
