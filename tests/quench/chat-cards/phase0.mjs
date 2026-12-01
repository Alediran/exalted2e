// tests/quench/chat-cards/phase0.mjs
import { register, sweep }     from "../_helpers/cleanup.mjs";
import { assertTestWorld }     from "../_helpers/world.mjs";
import { createTempCharacter } from "../_helpers/actors.mjs";

async function waitFor(predicate, { timeoutMs = 8000, intervalMs = 50 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ok = await predicate();
    if (ok) return ok;
    await new Promise(r => setTimeout(r, intervalMs));
  }
  throw new Error(`waitFor: predicate never returned truthy within ${timeoutMs}ms`);
}

export function registerChatBugfixes(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Chat card bug fixes (Phase 0)", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    it("[CHAT-PHASE0-01] NPC quick attack rolls the real pool and reports a number of successes", async () => {
      const npc = register(await Actor.create({
        name: "Q-CBF-NPC", type: "npc",
        system: { attacks: [{ name: "Claw", pool: 40, damage: "3L" }] },
      }));
      const target = await createTempCharacter({ name: "Q-CBF-Target" });
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");

      const msg = await ExaltedRoll.rollNpcAttack(npc, 0, { explicitTargetActor: target });
      assert.ok(msg, "a chat message was posted");
      assert.notInclude(msg.content, "undefined", "no 'undefined' in the card");
      assert.equal(msg.rolls.length, 1, "the message carries one real Roll");
      assert.equal(msg.rolls[0].terms[0].results.length, 40, "40 dice were rolled (pool not collapsed to 1)");
      assert.isTrue(msg.flags.exalted2e.npcAttack.hit, "40 dice beat the target DV");
    });

    it("[CHAT-PHASE0-02] healing-charm roll button heals the rolled successes", async () => {
      const actor = await createTempCharacter({ name: "Q-CBF-Healer" });
      await actor.applyDamage(3, "bashing");
      const before = actor.system.health.bashing;
      await actor.createEmbeddedDocuments("Item", [{
        name: "Q Heal Charm", type: "charm",
        system: { charmType: "simple", duration: "instant",
                  healingRoll: { enabled: true, pool: "30", bonus: "", damageType: "bashing", target: "self" } },
      }]);
      const charm = actor.items.find(i => i.name === "Q Heal Charm");

      await actor.sheet.render(true);
      await waitFor(() => actor.sheet.rendered && !!actor.sheet.element);
      const btn = await waitFor(() =>
        actor.sheet.element.querySelector(`[data-item-id='${charm.id}'] [data-action='rollHealingCharm']`));
      btn.click();

      await waitFor(() => actor.system.health.bashing < before);
      assert.isBelow(actor.system.health.bashing, before, "bashing damage went down");
      await actor.sheet.close();
    });

    it("[CHAT-PHASE0-03] Oath Botch button is not added to a non-roll message", async () => {
      const actor = await createTempCharacter({ name: "Q-CBF-Oath" });
      await actor.createEmbeddedDocuments("ActiveEffect", [{
        name: "Sacred Oath: test", img: "icons/svg/statue.svg",
        flags: { exalted2e: { oathBotch: { bindingEssence: 2, description: "test" } } },
      }]);
      const msg = await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor }), content: "<p>Just talking</p>",
      });
      await waitFor(() => document.querySelector(`[data-message-id="${msg.id}"]`));
      await new Promise(r => setTimeout(r, 200));
      assert.notOk(document.querySelector(`[data-message-id="${msg.id}"] .btn-oath-botch`),
        "no oath-botch button on a plain message");
    });

    it("[CHAT-PHASE0-04] hazard damage text has no 'undefined' and names the localized type", async () => {
      const { hazardDamageMessage } = await import("../../../module/data/region-behaviors/hazard-math.mjs");
      const text = hazardDamageMessage({ actorName: "Sole", hits: 2, traumaType: "lethal", hazardName: "Lava" }, game.i18n);
      assert.notInclude(text, "undefined");
      // The type is lower-case inside the sentence ("takes 2 lethal damage").
      assert.include(text, game.i18n.localize("EX2E.DamageLethal").toLowerCase());
      assert.include(text, "Lava");
    });
  });
}
