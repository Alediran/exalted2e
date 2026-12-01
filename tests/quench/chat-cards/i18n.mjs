// tests/quench/chat-cards/i18n.mjs
// Moved out of tests/quench/sheets/chat-card-bugfix.mjs by the Quench reorganization (Phase 2).
// Each describe() block is an exported function. chat-cards/bugfix-batch.mjs calls them in the old order.
import { sweep, cleanupOnAfter } from "../_helpers/cleanup.mjs";
import { assertTestWorld } from "../_helpers/world.mjs";
import { createTempCharacter } from "../_helpers/actors.mjs";
import { damageTypeInline } from "../../../module/combat/affliction-math.mjs";
import { ExaltedRoll } from "../../../module/rolls/exalted-roll.mjs";
import { deleteNewMessages, waitFor, renderToElement } from "../_helpers/chat-cards.mjs";

export function describeTranslatedCardText(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Translated card text", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    /** Parse a message's stored HTML into a detached element. */
    function contentElement(msg) {
      const div = document.createElement("div");
      div.innerHTML = msg.content;
      return div;
    }

    it("[CHAT-I18N-01] poison tick card shows the localized damage type", async () => {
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

    it("[CHAT-I18N-02] demon summon card shows a localized binding duration", async () => {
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

    it("[CHAT-I18N-03] ghost binding duration resolves through the lang keys", async () => {
      const { ghostBindingTerm, formatBindingDuration } = await import("../../../module/ui/summon-duration.mjs");
      for (const k of ["SummonDurationWeek", "SummonDurationWeeks", "SummonDurationMonth",
                       "SummonDurationMonths", "SummonDurationYear", "SummonDurationYears"]) {
        assert.ok(game.i18n.has(`EX2E.${k}`), `EX2E.${k} is loaded`);
      }
      const text = formatBindingDuration(ghostBindingTerm({ casterWp: 3, essence: 2 }), game.i18n);
      assert.equal(text, game.i18n.format("EX2E.SummonDurationWeeks", { count: 6 }));
      assert.notInclude(text, "EX2E.", "no raw key in the text");
    });

    it("[CHAT-I18N-04] es.json translates the unit-action card keys", async () => {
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

    it("[CHAT-I18N-05] thaumaturgy card uses the language override and enriches links", async () => {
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

    it("[CHAT-I18N-06] resplendency card uses the language override and enriches links", async () => {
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
}

export function describeSentenceText(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Sentence text", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    it("[CHAT-I18N-07] the poison tick sentence uses a lower-case damage type in the current language", () => {
      const label  = game.i18n.localize("EX2E.DamageLethal");
      const inline = damageTypeInline("lethal", game.i18n);
      assert.equal(inline, label.toLocaleLowerCase(game.i18n.lang), "label is lower-cased");
      const line = game.i18n.format("EX2E.PoisonTickDamage", { damage: 3, type: inline });
      assert.include(line, inline, "sentence carries the lower-case type");
      assert.notInclude(line, label === inline ? "\u0000" : label, "sentence does not carry the capitalized label");
    });
  });
}

export function describeCraftingLabels(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Crafting labels", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    it("[CHAT-I18N-08] the crafting dialog shows the short Rating label", async () => {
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
}
