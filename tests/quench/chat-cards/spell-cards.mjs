// tests/quench/chat-cards/spell-cards.mjs
// Moved out of tests/quench/sheets/chat-card-bugfix.mjs by the Quench reorganization (Phase 2).
// Each describe() block is an exported function. chat-cards/bugfix-batch.mjs calls them in the old order.
import { sweep } from "../_helpers/cleanup.mjs";
import { assertTestWorld } from "../_helpers/world.mjs";
import { createTempCharacter } from "../_helpers/actors.mjs";
import { deleteNewMessages, waitFor, renderToElement, TPL } from "../_helpers/chat-cards.mjs";

export function describeSpellSummonManseCards(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Spell, summon and manse cards", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    it("[CHAT-SPELL-01] spell soak reads a real character's derived soak", async () => {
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

    it("[CHAT-SPELL-02] spell attack card shows the post-soak pool, or the Hardness banner", async () => {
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

    it("[CHAT-SPELL-03] demon summon: a botch renders a Botch banner, not Not Bound", async () => {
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

    it("[CHAT-SPELL-04] demon summon: a plain failure still renders Not Bound", async () => {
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

    it("[CHAT-SPELL-05] manse card (real path): the subtitle names the manse and its owner", async () => {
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

    it("[CHAT-SPELL-06] manse card: without a subtitle it falls back to the actor name", async () => {
      const el = await renderToElement(TPL("manse-construction-card"), {
        actorName: "Q Builder", title: game.i18n.localize("EX2E.ManseRepairTitle"),
        lines: [game.i18n.localize("EX2E.ManseRepairFail")], warning: "",
      });
      assert.equal(el.querySelector(".ex2e-card__subtitle")?.textContent, "Q Builder");
    });
  });
}
