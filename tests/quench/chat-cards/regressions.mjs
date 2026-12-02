// tests/quench/chat-cards/phase0.mjs
import { sweep }               from "../_helpers/cleanup.mjs";
import { assertTestWorld }     from "../_helpers/world.mjs";
import { createTempCharacter } from "../_helpers/actors.mjs";
import { waitFor } from "../_helpers/wait.mjs";

export function registerChatBugfixes(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Chat card bug fixes (Phase 0)", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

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

  });
}
