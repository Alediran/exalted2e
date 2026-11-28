// tests/quench/sheets/chat-card-shell.mjs
import { sweep }               from "../_helpers/cleanup.mjs";
import { assertTestWorld }     from "../_helpers/world.mjs";
import { createTempCharacter } from "../_helpers/actors.mjs";
import { createTempCharm }     from "../_helpers/charms.mjs";

async function waitFor(predicate, { timeoutMs = 8000, intervalMs = 50 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ok = await predicate();
    if (ok) return ok;
    await new Promise(r => setTimeout(r, intervalMs));
  }
  throw new Error(`waitFor: predicate never returned truthy within ${timeoutMs}ms`);
}

/** The rendered `.ex2e-card` for a posted message. */
async function renderedCard(msg) {
  return waitFor(() => document.querySelector(`[data-message-id="${msg.id}"] .ex2e-card`));
}

export function registerChatCardShell(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Chat card shell (Phase 1a cards)", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    it("[CCS-1] generic roll renders as a roll-family card with a banner", async () => {
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      const msg = await new ExaltedRoll({ pool: 4, flavor: "Q CCS roll" }).toMessage({});
      const card = await renderedCard(msg);
      assert.ok(card.classList.contains("ex2e-card--roll"));
      assert.equal(card.querySelector(".ex2e-card__title")?.textContent, "Q CCS roll");
      assert.ok(card.querySelector(".ex2e-card__banner"), "result banner present");
      assert.equal(card.querySelectorAll(".die-result").length, 4);
    });

    it("[CCS-2] cardFamily option changes the family", async () => {
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      const msg = await new ExaltedRoll({ pool: 2, cardFamily: "combat" }).toMessage({});
      const card = await renderedCard(msg);
      assert.ok(card.classList.contains("ex2e-card--combat"));
    });

    it("[CCS-3] charm activation card: charm family, image header, Reverse becomes done", async () => {
      const actor = await createTempCharacter({ name: "Q-CCS-Charm" });
      // Essence 5 keeps the derived mote pool large enough (memory: motes max is derived).
      await actor.update({ "system.essence.value": 5 });
      const charm = await createTempCharm(actor, { name: "Q CCS Charm", cost: { formula: "1m" }, duration: "instant" });
      const ok = await charm.activateCharm({ skipXpConfirm: true });
      assert.isTrue(ok, "activation succeeded");
      const msg = await waitFor(() => Array.from(game.messages.values())
        .find(m => m.flags?.exalted2e?.charmActivation?.charmId === charm.id));
      const card = await renderedCard(msg);
      assert.ok(card.classList.contains("ex2e-card--charm"));
      assert.ok(card.classList.contains("ex2e-item-card"), "old hook class kept");
      assert.ok(card.querySelector(".ex2e-card__icon img"), "item image in the header");
      const btn = card.querySelector(".btn-reverse-charm");
      assert.ok(btn?.classList.contains("ex2e-btn"), "Reverse is an .ex2e-btn");
      btn.click();
      await waitFor(() => document.querySelector(`[data-message-id="${msg.id}"] .btn-reverse-charm.is-reversed`));
      assert.ok(true, "Reverse button reached the done (is-reversed) state");
    });

    it("[CCS-4] spell cast and DB flux templates render through the shell", async () => {
      const render = foundry.applications.handlebars.renderTemplate;
      const spell = await render("systems/exalted2e/templates/chat/spell-cast.hbs", {
        actorName: "Caster", spellName: "Q Spell", traditionLabel: "Sorcery", circleLabel: "Terrestrial",
        description: "<p>desc</p>", motesSpent: 10, motePoolLabel: "peripheral", wpSpent: 1,
      });
      assert.include(spell, "ex2e-card--sorcery");
      assert.include(spell, "btn-reverse-spell");

      const flux = await render("systems/exalted2e/templates/chat/db-flux-card.hbs", {
        actorName: "Q DB", actorId: "abc", tier: "bonfire", tierLabel: "Bonfire",
        intervalText: "1L every 9 ticks", soakText: "Lethal soak immune", rangeText: "Range: 1 yd",
      });
      assert.include(flux, "ex2e-card--anima");
      assert.include(flux, "ex2e-card__banner--warning");
      assert.include(flux, 'data-actor-id="abc"');
    });

    it("[CCS-5] charm-activation-combined and item-card templates render through the shell", async () => {
      const render = foundry.applications.handlebars.renderTemplate;
      const combined = await render("systems/exalted2e/templates/chat/charm-activation-combined.hbs", {
        title: "", actorName: "A",
        entries: [{ charmName: "Charm One", costDisplay: "2m", charmImg: "" }],
        canReverse: true, socialSubtle: true,
      });
      assert.include(combined, "ex2e-card--charm");
      assert.include(combined, "btn-reverse-charm");
      assert.include(combined, "ex2e-card__banner--info");

      const card = await render("systems/exalted2e/templates/chat/item-card.hbs", {
        item: { name: '<b>x</b>&"', img: "icons/svg/item-bag.svg", type: "charm",
                system: { cost: { formula: "—" }, charmType: "simple", duration: "instant" } },
        cardFamily: "charm", cardSubtitle: "A · Charm", hasDescription: false,
        activation: {
          cooperation: { supporters: [{ name: "Ally", motesPaid: 2 }], bonusDice: 1 },
          tiersApplied: [{ type: "passive", label: "Tier 1" }],
        },
        canReverse: true,
      });
      assert.include(card, "&lt;b&gt;x&lt;/b&gt;");
      assert.notInclude(card, "<b>x</b>");
      assert.include(card, "Ally");
      assert.include(card, "Tier 1");
      assert.include(card, "tier-applied-tag");
    });
  });
}
