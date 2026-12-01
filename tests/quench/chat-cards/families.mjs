// tests/quench/chat-cards/families.mjs
// Render checks for the Phase 2 chat-card migrations. Each Phase 2 task adds
// its it() blocks inside the describe below (prefixes CC2-A … CC2-F).
import { sweep, cleanupOnAfter } from "../_helpers/cleanup.mjs";
import { ExaltedRoll }         from "../../../module/rolls/exalted-roll.mjs";
import { assertTestWorld }     from "../_helpers/world.mjs";
import { createTempCharacter } from "../_helpers/actors.mjs";
import { waitFor, deleteNewMessages } from "../_helpers/wait.mjs";
import { renderToElement, TPL } from "../_helpers/chat-cards.mjs";

export function registerChatCardPhase2(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Chat card shell (Phase 2 cards)", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    it("[CHAT-FAMILY-01] the shell helpers are registered", () => {
      for (const h of ["ex2eCard", "ex2eCardSection", "ex2eCardBanner"]) {
        assert.ok(Handlebars.helpers[h], h);
      }
    });

    // ── Task 2: combat declarations ────────────────────────────────────────
    /** Banner states in DOM order, e.g. ["warning", "info"]. */
    const bannerStates = card => [...card.querySelectorAll(".ex2e-card__banner")]
      .map(b => [...b.classList].find(c => c.startsWith("ex2e-card__banner--"))?.slice("ex2e-card__banner--".length));

    it("[CHAT-FAMILY-02] action declared: combat card, action as title, Speed and DV rows", async () => {
      const el = await renderToElement(TPL("action-declared"), {
        actorName: "Q CC2 Actor", label: "Q Move", speed: 3, dvPenalty: 1,
      });
      const card = el.querySelector(":scope > .ex2e-card");
      assert.ok(card, "root is the shell");
      assert.ok(card.classList.contains("ex2e-card--combat"), "combat family");
      assert.ok(card.classList.contains("ex2e-action-card"), "old root class kept");
      assert.equal(card.querySelector(".ex2e-card__title")?.textContent, "Q Move");
      assert.include(card.querySelector(".ex2e-card__subtitle")?.textContent, "Q CC2 Actor");
      assert.equal(card.querySelectorAll(".ex2e-card__kv").length, 2, "Speed + DV penalty");
      assert.include(card.textContent, "−1");
      assert.equal(card.querySelectorAll("button").length, 0, "no buttons");

      const noDv = (await renderToElement(TPL("action-declared"), {
        actorName: "Q CC2 Actor", label: "Q Release", speed: 0, dvPenalty: 0,
      })).querySelector(":scope > .ex2e-card");
      const rows = noDv.querySelectorAll(".ex2e-card__kv");
      assert.equal(rows.length, 1, "DV row hidden at 0");
      assert.equal(rows[0].lastElementChild.textContent, "0", "speed 0 still shown");
    });

    it("[CHAT-FAMILY-03] flurry declared: summary rows, numbered actions, attack button keeps its data-*", async () => {
      const el = await renderToElement(TPL("flurry-declared"), {
        actorId: "qCC2Actor", actorName: "Q CC2 Flurrier",
        count: 3, dicePenalty: 2, speed: 5, dvPenalty: 3,
        actions: [
          { name: "Q Sword: Slash", speed: 5, dvMod: 1, isAttack: true, weaponId: "qCC2Wpn", modeIndex: 1 },
          { name: "Draw", speed: 5, dvMod: 0, isDraw: true, drawnWeaponName: "" },
          { name: "Move", speed: 3, dvMod: 0 },
        ],
      });
      const card = el.querySelector(":scope > .ex2e-card");
      assert.ok(card.classList.contains("ex2e-card--combat"), "combat family");
      assert.ok(card.classList.contains("ex2e-flurry-card"), "old root class kept");
      assert.equal(card.querySelector(".ex2e-card__title")?.textContent, game.i18n.localize("EX2E.Flurry"));
      assert.include(card.querySelector(".ex2e-card__subtitle")?.textContent, "Q CC2 Flurrier");
      assert.deepEqual(
        [...card.querySelectorAll(".flurry-card-action .action-index")].map(e => e.textContent),
        ["1.", "2.", "3."]);

      const btns = card.querySelectorAll(".btn-flurry-attack");
      assert.equal(btns.length, 1, "one button, for the attack action only");
      const b = btns[0];
      assert.ok(b.classList.contains("ex2e-btn"), "shell button");
      assert.equal(b.type, "button");
      assert.equal(b.dataset.actorId, "qCC2Actor", "actor id from @root");
      assert.equal(b.dataset.weaponId, "qCC2Wpn");
      assert.equal(b.dataset.modeIndex, "1");
      assert.equal(card.querySelectorAll(".ex2e-btn--primary").length, 0, "attack buttons are equal choices");
      assert.include(card.querySelector(".action-detail")?.textContent,
        game.i18n.localize("EX2E.FlurryDrawUnspecified"));
      assert.notInclude(card.textContent, "Spd", "speed label is localized");
    });

    it("[CHAT-FAMILY-04] clinch sub-actions: title per action, full sentence, damage row and banners", async () => {
      const cases = {
        hold:    { key: "EX2E.ClinchHold",    desc: "EX2E.ClinchActionHoldDesc",    banners: [] },
        crush:   { key: "EX2E.ClinchCrush",   desc: "EX2E.ClinchActionCrushDesc",   banners: [], damage: 4 },
        throw:   { key: "EX2E.ClinchThrow",   desc: "EX2E.ClinchActionThrowDesc",   banners: ["warning", "info"], damage: 4, prone: true },
        release: { key: "EX2E.ClinchRelease", desc: "EX2E.ClinchActionReleaseDesc", banners: ["info"] },
      };
      for (const [subAction, c] of Object.entries(cases)) {
        // Context shape from rolls/clinch.mjs applyClinchSubAction
        const el = await renderToElement(TPL("clinch-action"), {
          subAction, controllerName: "Q Ctrl", heldName: "Q Held", damage: c.damage, prone: c.prone,
        });
        const card = el.querySelector(":scope > .ex2e-card");
        assert.ok(card.classList.contains("ex2e-card--combat"), `${subAction}: combat family`);
        assert.ok(card.classList.contains("ex2e-clinch-action-card"), `${subAction}: old root class`);
        assert.ok(card.classList.contains(`clinch-action-${subAction}`), `${subAction}: sub-action class`);
        assert.include(card.querySelector(".ex2e-card__title")?.textContent, game.i18n.localize(c.key));
        assert.equal(card.querySelector(".ex2e-card__subtitle")?.textContent, "Q Ctrl → Q Held");
        assert.equal(card.querySelector(".clinch-action-desc")?.textContent.trim(),
          `Q Ctrl ${game.i18n.localize(c.desc)}`, `${subAction}: one clean sentence`);
        assert.deepEqual(bannerStates(card), c.banners, `${subAction}: banners`);
        const dmgRow = [...card.querySelectorAll(".ex2e-card__kv")]
          .find(r => r.firstElementChild?.textContent === game.i18n.localize("EX2E.Damage"));
        if (c.damage) assert.equal(dmgRow?.lastElementChild.textContent, "4", `${subAction}: damage`);
        else assert.notOk(dmgRow, `${subAction}: no damage row`);
        assert.equal(card.querySelectorAll("button").length, 0);
      }
    });

    it("[CHAT-FAMILY-05] clinch control roll (real path): outcome class matches the banner and successes", async () => {
      const { rollClinchControl } = await import("../../../module/rolls/clinch.mjs");
      const grappler = await createTempCharacter({ name: "Q CC2 Grappler", str: 5 });
      const held     = await createTempCharacter({ name: "Q CC2 Held", str: 1 });
      const seen = new Set(game.messages.map(m => m.id));
      const out = await rollClinchControl(grappler, held);
      const msg = game.messages.find(m => !seen.has(m.id) && m.content.includes("ex2e-clinch-established-card"));
      assert.ok(msg, "clinch card posted");
      const card = await waitFor(() => document.querySelector(`[data-message-id="${msg.id}"] .ex2e-card`));
      assert.ok(card.classList.contains("ex2e-card--combat"), "combat family");
      assert.ok(card.classList.contains(out.attackerWins ? "clinch-success" : "clinch-failed"), "outcome class");
      assert.deepEqual(bannerStates(card), [out.attackerWins ? "success" : "failure"]);
      assert.equal(card.querySelector(".ex2e-card__subtitle")?.textContent, "Q CC2 Grappler → Q CC2 Held");
      assert.deepEqual(
        [...card.querySelectorAll(".clinch-row .clinch-successes")].map(e => Number(e.textContent)),
        [out.attackerSuccesses, out.defenderSuccesses]);

      // The failed branch, rendered with a fixed context.
      const failed = (await renderToElement(TPL("clinch-established"), {
        established: false, controllerName: "Q A", heldName: "Q B",
        attackerSuccesses: 1, defenderSuccesses: 3, controlMargin: 0,
      })).querySelector(":scope > .ex2e-card");
      assert.ok(failed.classList.contains("clinch-failed"));
      assert.deepEqual(bannerStates(failed), ["failure"]);
      assert.notInclude(failed.textContent, game.i18n.localize("EX2E.ClinchControlMargin"), "no margin on failure");
    });

    it("[CHAT-FAMILY-06] coordination card: success banner carries the DV reduction, failure hides the target", async () => {
      // Context shape from ui/action-quickbar.mjs _handleCoordinate
      const base = {
        coordinatorName: "Q CC2 Coord", targetName: "Q CC2 Foe", pool: 6, difficulty: 1, tick: 4,
        failLabel: game.i18n.localize("EX2E.CoordinationFailed"),
      };
      const card = (await renderToElement(TPL("coordination-card"), {
        ...base, successes: 3, dvReduction: 2, success: true,
      })).querySelector(":scope > .ex2e-card");
      assert.ok(card.classList.contains("ex2e-card--combat"), "combat family");
      assert.ok(card.classList.contains("ex2e-coordination-card"), "old root class kept");
      assert.equal(card.querySelector(".ex2e-card__title")?.textContent, game.i18n.localize("EX2E.CoordinatedAttack"));
      assert.equal(card.querySelector(".ex2e-card__subtitle")?.textContent, "Q CC2 Coord");
      assert.include(card.querySelector(".ex2e-card__banner--success .ex2e-card__banner-detail")?.textContent,
        game.i18n.format("EX2E.CoordinationDVReduction", { amount: 2, tick: 4 }));
      assert.include(card.querySelector(".coord-target-row")?.textContent, "Q CC2 Foe");

      const fail = (await renderToElement(TPL("coordination-card"), {
        ...base, successes: 0, dvReduction: 0, success: false,
      })).querySelector(":scope > .ex2e-card");
      assert.include(fail.querySelector(".ex2e-card__banner--failure")?.textContent, base.failLabel);
      assert.notOk(fail.querySelector(".coord-target-row"), "target shown only on success");
    });

    it("[CHAT-FAMILY-07] stunt reward (real path): roll family, class still in message.content", async () => {
      const { payStuntRewardImmediate } = await import("../../../module/combat/stunt-payment.mjs");
      const actor = await createTempCharacter({ name: "Q CC2 Stunter" });
      const seen = new Set(game.messages.map(m => m.id));
      await payStuntRewardImmediate(actor, { stunt: 2, advancesMotivation: false, rewardKind: "motes" });
      const msg = game.messages.find(m => !seen.has(m.id) && m.content.includes("ex2e-stunt-reward-card"));
      assert.ok(msg, "stunt card posted, found by the class tests/quench/_helpers/stunts.mjs uses");
      const card = await waitFor(() => document.querySelector(`[data-message-id="${msg.id}"] .ex2e-card`));
      assert.ok(card.classList.contains("ex2e-card--roll"), "roll family");
      assert.equal(card.querySelector(".ex2e-card__title")?.textContent, game.i18n.localize("EX2E.StuntRewardCardTitle"));
      assert.equal(card.querySelector(".ex2e-card__subtitle")?.textContent, "Q CC2 Stunter");
      assert.equal(card.querySelectorAll(".stunt-reward-line").length, 1, "one reward line");

      // The waste branch, rendered with a fixed context (pool headroom is hard to pin live).
      const waste = (await renderToElement(TPL("stunt-reward"), {
        actorName: "", rewards: [{ stunt: 3, motes: 6, willpower: 1 }],
        hasWaste: true, wastedMotes: 2, wastedWillpower: 0,
      })).querySelector(":scope > .ex2e-card");
      assert.notOk(waste.querySelector(".ex2e-card__subtitle"), "no subtitle without an actor name");
      const lines = waste.querySelectorAll(".stunt-reward-waste");
      assert.equal(lines.length, 1, "only the motes waste line");
      assert.include(lines[0].textContent, game.i18n.format("EX2E.StuntRewardWasted", { n: 2 }));
      assert.include(lines[0].textContent, game.i18n.localize("EX2E.StuntRewardMotes"));
    });

    // ── Task 3 ──
    it("[CHAT-FAMILY-08] hazard resist card: combat family, button keeps every data-* and the hazard name", async () => {
      const actor = await createTempCharacter({ name: "Q-CC2B-Hazard" });
      // Same context as #postResistanceCard (data/region-behaviors/hazard-damage.mjs).
      const context = {
        hazardName: "Q CC2B Lava", actorId: actor.id, regionId: "reg1", behaviorId: "beh1",
        damagePool: "4", traumaType: "lethal",
        traumaLine: game.i18n.format("EX2E.HazardTraumaLine", { type: game.i18n.localize("EX2E.DamageLethal") }),
        difficulty: 3,
      };
      const msg = await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor }),
        content: await foundry.applications.handlebars.renderTemplate(TPL("hazard-resistance"), context),
      });
      const card = await waitFor(() =>
        document.querySelector(`[data-message-id="${msg.id}"] .ex2e-hazard-resistance-card`));
      assert.ok(card.classList.contains("ex2e-card"), "hook class sits on the shell root");
      assert.ok(card.classList.contains("ex2e-card--combat"), "combat family");
      assert.equal(card.querySelector(".ex2e-card__title")?.textContent, "Q CC2B Lava");
      assert.include(card.textContent, context.traumaLine);
      const btn = card.querySelector("[data-action='rollHazardResistance']");
      assert.ok(btn?.classList.contains("ex2e-hazard-resist-btn"), "hook class kept");
      assert.ok(btn.classList.contains("ex2e-btn"), "shell button");
      assert.equal(btn.type, "button");
      assert.deepInclude({ ...btn.dataset }, {
        actorId: actor.id, regionId: "reg1", behaviorId: "beh1", hazardName: "Q CC2B Lava",
        damagePool: "4", traumaType: "lethal", resistDifficulty: "3",
      });
      assert.isAtMost(card.querySelectorAll(".ex2e-btn--primary").length, 1);
    });

    it("[CHAT-FAMILY-09] status resist card: combat family, Roll Resist keeps its data-*", async () => {
      // Same fields as _postStatusResistCard (hooks/chat-cards.mjs).
      const el = await renderToElement(TPL("status-resist-card"), {
        targetActorId: "tgt1", targetName: "Mark", attackerName: "Sole",
        charmName: "Q CC2B Crippling Charm", status: "Crippling",
        resistPool: "@sta + @resistance", onFail: "applyCrippling",
      });
      const card = el.querySelector(".ex2e-card.status-resist-card");
      assert.ok(card, "shell root with the old class");
      assert.ok(card.classList.contains("ex2e-card--combat"));
      assert.equal(card.querySelector(".ex2e-card__title")?.textContent, "Q CC2B Crippling Charm");
      const subtitle = card.querySelector(".ex2e-card__subtitle")?.textContent ?? "";
      assert.include(subtitle, "Crippling");
      assert.include(subtitle, game.i18n.localize("EX2E.ResistRoll"));
      assert.include(card.textContent, "Sole");
      assert.include(card.textContent, "Mark");
      const btn = card.querySelector(".btn-roll-resist");
      assert.ok(btn?.classList.contains("ex2e-btn"), "shell button");
      assert.equal(btn.type, "button");
      assert.deepInclude({ ...btn.dataset }, {
        targetId: "tgt1", resistPool: "@sta + @resistance", onFail: "applyCrippling", status: "Crippling",
      });
      assert.equal(card.querySelectorAll(".ex2e-btn--primary").length, 1);
    });

    it("[CHAT-FAMILY-10] afflictTargets posts a combat-family affliction card", async () => {
      const victim = await createTempCharacter({ name: "Q-CC2B-Victim" });
      const [poison] = await victim.createEmbeddedDocuments("Item", [{
        name: "Q CC2B Venom", type: "poison",
        system: { damage: "2", damageType: "lethal", interval: "hour", duration: "3 hours" },
      }]);
      const { afflictTargets } = await import("../../../module/combat/affliction.mjs");
      const before = game.messages.size;
      await afflictTargets(poison, [victim], { intervals: 2 });
      await waitFor(() => game.messages.size > before);
      const msg = game.messages.contents.at(-1);
      const card = await waitFor(() =>
        document.querySelector(`[data-message-id="${msg.id}"] .ex2e-card.affliction-card`));
      assert.ok(card.classList.contains("ex2e-card--combat"));
      assert.equal(card.querySelector(".ex2e-card__title")?.textContent,
        game.i18n.format("EX2E.AfflictedTitle", { name: "Q CC2B Venom" }));
      assert.equal(card.querySelector(".ex2e-card__subtitle")?.textContent, "Q-CC2B-Victim");
      assert.equal(card.querySelector(".ex2e-card__section .ex2e-card__label")?.textContent,
        game.i18n.localize("EX2E.AfflictionsHeader"));
      assert.include(card.textContent,
        game.i18n.format("EX2E.AfflictedTargets", { targets: "Q-CC2B-Victim" }));
      assert.equal(card.querySelectorAll("button").length, 0, "no buttons");
      assert.notOk(card.querySelector(".ex2e-card__banner"), "no warning banner");
    });

    it("[CHAT-FAMILY-11] affliction card: one row per line, warning becomes a warning banner", async () => {
      const el = await renderToElement(TPL("affliction-card"), {
        actorName: "Sole", title: "Q CC2B Pox", lines: ["Line A", "Line B"], warning: "Q CC2B warning",
      });
      const card = el.querySelector(".ex2e-card.affliction-card");
      assert.ok(card);
      const rows = [...card.querySelectorAll(".ex2e-card__section > div:not(.ex2e-card__label)")]
        .map(d => d.textContent);
      assert.deepEqual(rows, ["Line A", "Line B"]);
      assert.equal(card.querySelector(".ex2e-card__banner--warning .ex2e-card__banner-text")?.textContent,
        "Q CC2B warning");
    });

    it("[CHAT-FAMILY-12] shapeshift card: charm family, form and DBT branches", async () => {
      const toLabel = game.i18n.localize("EX2E.ShapeshiftToForm");
      const costLabel = game.i18n.localize("EX2E.Cost");
      const kvs = card => [...card.querySelectorAll(".ex2e-card__kv")]
        .map(r => [...r.children].map(c => c.textContent.trim()));

      // Same fields as the shapeshift action (ui/action-quickbar.mjs).
      const formEl = await renderToElement(TPL("shapeshift-card"), {
        actorName: "Q CC2B Lunar", targetName: "Q CC2B Tiger", cost: 3, isDBT: false, toLabel,
      });
      const card = formEl.querySelector(".ex2e-card.ex2e-shapeshift-card");
      assert.ok(card, "shell root with the old class");
      assert.ok(card.classList.contains("ex2e-card--charm"));
      assert.equal(card.querySelector(".ex2e-card__title")?.textContent,
        game.i18n.localize("EX2E.ShapeshiftCardTitle"));
      assert.equal(card.querySelector(".ex2e-card__subtitle")?.textContent, "Q CC2B Lunar");
      assert.deepEqual(kvs(card), [[toLabel, "Q CC2B Tiger"], [costLabel, "3m"]]);
      assert.equal(card.querySelectorAll("button").length, 0, "no buttons");

      const dbtEl = await renderToElement(TPL("shapeshift-card"), {
        actorName: "Q CC2B Lunar", targetName: "Q CC2B Tiger", cost: 5, isDBT: true, toLabel,
      });
      const dbt = dbtEl.querySelector(".ex2e-card.ex2e-shapeshift-card");
      assert.include(dbt.textContent, game.i18n.localize("EX2E.ShapeshiftCardDBT"));
      assert.deepEqual(kvs(dbt), [[costLabel, "5m"]], "DBT shows only the cost row");
    });

    // ── Task 4: mass combat (CC2-C) ────────────────────────────────────────
    const cc2cDie = (face, cls = "") => ({ face, cls });
    const CC2C_MC_BASE = {
      attackerName: "QC2 Attacker", defenderName: "QC2 Defender",
      attackPool: 6, aimBonus: 1, attackSuccesses: 3, ccrBonus: 2, might: 1, magDiff: -1,
      effectiveSuccesses: 5, defenderDrill: 2, defenderDV: 0,
      heroAttacker: false, heroDefender: false, hit: true, ranged: false,
      atkDiceDetails: [cc2cDie(7, "success"), cc2cDie(10, "double-success"), cc2cDie(3)],
      dmgRating: 4, endurance: 2, armor: 1, dmgSuccesses: 3, endSuccesses: 1, netDamage: 1,
      dmgDiceDetails: [cc2cDie(8, "success")], endDiceDetails: [cc2cDie(9, "success")],
      heroDmgPool: 0, soak: 0, minDamage: 0,
      healthBefore: 1, healthAfterDamage: 0, healthAfter: 5, magBefore: 5, magAfterDamage: 4, magLostToDamage: 1,
      routPool: 3, routFormMod: 1, routDiff: 2, routSuccesses: 0, routHolds: false,
      routDiceDetails: [cc2cDie(2)], magAfterRout: 3,
      showExhaustionButtons: true,
      attackerIsUnit: true, attackerActorId: "qc2AtkUnit00001", attackerCharged: true,
      defenderIsUnit: true, defenderActorId: "qc2DefUnit00001",
      defChokepoint: false, defChokepointLabel: "",
    };
    const cc2cUnitAction = (actionKey, extra = {}) => renderToElement(TPL("unit-action-result"), {
      actionKey, attackerName: "QC2 Unit", pool: 4, successes: 2, difficulty: 2,
      diceDetails: [cc2cDie(7, "success"), cc2cDie(1, "one")], ...extra,
    });

    it("[CHAT-FAMILY-13] mass combat unit vs unit: combat card, both Exhaustion buttons, rout and warning banners", async () => {
      const chokeLabel = game.i18n.format("EX2E.ChokepointWarning", { max: 2 });
      const el = await renderToElement(TPL("mass-combat-result"), {
        ...CC2C_MC_BASE, defChokepoint: true, defChokepointLabel: chokeLabel,
      });
      const card = el.querySelector(":scope > .ex2e-card");
      assert.ok(card?.classList.contains("ex2e-card--combat"), "combat family");
      assert.ok(card.classList.contains("mass-combat-result"), "old root class kept through cardClass");
      const title = card.querySelector(".ex2e-card__title").textContent;
      assert.include(title, "QC2 Attacker");
      assert.include(title, "QC2 Defender");
      assert.include(card.querySelector(".ex2e-card__label").textContent, game.i18n.localize("EX2E.MassCombatAttack"));
      assert.equal(card.querySelectorAll(".dice-results").length, 4, "attack, damage, endurance and rout dice");
      assert.ok(card.querySelector(".ex2e-card__banner--success"), "Hit banner");
      assert.ok(card.querySelector(".ex2e-card__banner--failure"), "Routed banner");
      const warnings = [...card.querySelectorAll(".ex2e-card__banner--warning .ex2e-card__banner-text")].map(e => e.textContent);
      assert.include(warnings, `QC2 Defender ${game.i18n.localize("EX2E.UnitHesitates")}`);
      assert.include(warnings, chokeLabel);
      const btns = [...card.querySelectorAll("button[data-action='roll-exhaustion']")];
      assert.equal(btns.length, 2, "one Exhaustion button per unit side");
      assert.deepEqual(btns.map(b => b.dataset.actorId), ["qc2AtkUnit00001", "qc2DefUnit00001"]);
      assert.deepEqual(btns.map(b => b.dataset.charged), ["true", "false"]);
      for (const b of btns) {
        assert.ok(b.classList.contains("ex2e-btn") && b.classList.contains("mc-exhaustion-btn"), "shell button keeps its hook class");
        assert.equal(b.type, "button");
      }
      assert.equal(card.querySelectorAll(".ex2e-btn--primary").length, 0, "no primary: equal choices");
    });

    it("[CHAT-FAMILY-14] mass combat real path: unit attacks hero, the posted card has the unit's Exhaustion button", async () => {
      const { rollMassCombatAttack } = await import("../../../module/rolls/mass-combat-roll.mjs");
      const hero = await createTempCharacter({ name: "Q-CC2C-Hero" });
      const unit = await Actor.create({
        name: "Q-CC2C-Unit", type: "unit",
        system: { magnitude: { value: 3, max: 3 }, drill: 2, might: 1, endurance: 2, morale: 3 },
      });
      let msg;
      try {
        await rollMassCombatAttack(unit, { explicitTargetActor: hero });
        msg = game.messages.contents.findLast(m => m.flags?.exalted2e?.massCombatAttack?.attackerActorId === unit.id);
        assert.ok(msg, "mass combat card posted");
        const card = await waitFor(() => document.querySelector(`[data-message-id="${msg.id}"] .ex2e-card.mass-combat-result`));
        assert.ok(card.classList.contains("ex2e-card--combat"), "combat family");
        assert.include(card.querySelector(".ex2e-card__label").textContent, game.i18n.localize("EX2E.UnitAttacksHero"));
        assert.ok(card.querySelector(".ex2e-card__banner"), "Hit or Miss banner");
        const btns = card.querySelectorAll("button[data-action='roll-exhaustion']");
        assert.equal(btns.length, 1, "only the unit side gets an Exhaustion button");
        assert.equal(btns[0].dataset.actorId, unit.id);
        assert.ok(btns[0].classList.contains("ex2e-btn"), "shell button");
      } finally {
        await msg?.delete();
        await unit.delete();
      }
    });

    it("[CHAT-FAMILY-15] mass combat hero → unit hit, and unit → hero miss", async () => {
      const hero = await renderToElement(TPL("mass-combat-result"), {
        ...CC2C_MC_BASE,
        attackerName: "QC2 Hero", defenderName: "QC2 Unit",
        heroAttacker: true, defenderDV: 3, heroDmgPool: 5, netDamage: 1,
        dmgDiceDetails: [cc2cDie(8, "success"), cc2cDie(9, "success")],
        healthBefore: 3, healthAfterDamage: 2, healthAfter: 2, magBefore: 4, magAfterDamage: 4, magLostToDamage: 0, magAfterRout: 4,
        attackerIsUnit: false, attackerCharged: false, defenderActorId: "qc2DefUnit00002",
      });
      assert.include(hero.querySelector(".ex2e-card__label").textContent, game.i18n.localize("EX2E.HeroAttacksUnit"));
      assert.equal(hero.querySelectorAll(".dice-results").length, 2, "attack and damage dice, no rout");
      assert.notOk(hero.querySelector(".ex2e-card__banner--warning"), "no hesitation or chokepoint banner");
      const heroBtns = hero.querySelectorAll("button[data-action='roll-exhaustion']");
      assert.equal(heroBtns.length, 1, "only the unit (defender) gets a button");
      assert.equal(heroBtns[0].dataset.actorId, "qc2DefUnit00002");
      assert.equal(heroBtns[0].dataset.charged, "false");

      const miss = await renderToElement(TPL("mass-combat-result"), {
        ...CC2C_MC_BASE,
        attackerName: "QC2 Unit", defenderName: "QC2 Hero",
        heroDefender: true, hit: false, magDiff: 0, defenderDV: 4,
        attackerActorId: "qc2AtkUnit00003", attackerCharged: false, defenderIsUnit: false,
      });
      assert.equal(miss.querySelector(".ex2e-card__banner--failure .ex2e-card__banner-text")?.textContent,
        game.i18n.localize("EX2E.MassCombatMiss"));
      assert.notOk(miss.querySelector(".ex2e-card__banner--success"), "no Hit banner");
      assert.equal(miss.querySelectorAll(".ex2e-card__section").length, 1, "attack section only");
      assert.equal(miss.querySelectorAll("button[data-action='roll-exhaustion']").length, 1, "attacker button only");
    });

    it("[CHAT-FAMILY-16] unit action Change Formation: combat card, success banner, formation shown by its label", async () => {
      const el = await cc2cUnitAction("change-formation", { success: true, newFormation: "skirmish" });
      const card = el.querySelector(":scope > .ex2e-card");
      assert.ok(card?.classList.contains("ex2e-card--combat"), "combat family");
      assert.ok(card.classList.contains("unit-action"), "old root class kept through cardClass");
      assert.equal(card.querySelector(".ex2e-card__title").textContent, "QC2 Unit");
      assert.equal(card.querySelector(".ex2e-card__label").textContent, game.i18n.localize("EX2E.ActionChangeFormation"));
      assert.equal(card.querySelector(".ex2e-card__banner--success .ex2e-card__banner-text")?.textContent,
        game.i18n.localize("EX2E.FormationChanged"));
      assert.equal(card.querySelector(".formation-tag")?.textContent, game.i18n.localize("EX2E.FormationSkirmish"),
        "formation key is localized");
      assert.notOk(card.querySelector("button"), "no buttons");
    });

    it("[CHAT-FAMILY-17] unit action Rally: the roll shows once, hesitation-cleared note kept", async () => {
      const el = await cc2cUnitAction("rally", {
        success: true, subEffect: "numbers", magnitudeBefore: 3, magnitudeAfter: 4, hesitationCleared: true,
      });
      assert.equal(el.querySelectorAll(".dice-results").length, 1, "one dice row");
      assert.equal(el.querySelectorAll(".die-result").length, 2, "each die once");
      assert.ok(el.querySelector(".ex2e-card__banner--success"), "Rally Succeeds banner");
      assert.include(el.querySelector(".ex2e-card__kv").textContent, "3 → 4");
      assert.include(el.querySelector(".hesitation-note.ex2e-card__note--accent")?.textContent ?? "",
        game.i18n.localize("EX2E.RallyHesitationCleared"));
    });

    it("[CHAT-FAMILY-18] unit action Disband and Signal: no roll rows", async () => {
      const disband = await cc2cUnitAction("disband", { pool: undefined, diceDetails: undefined });
      assert.equal(disband.querySelector(".ex2e-card__banner--botch .ex2e-card__banner-text")?.textContent,
        game.i18n.localize("EX2E.UnitDisbandedBanner"));
      assert.notOk(disband.querySelector(".dice-results"), "no dice");
      assert.notOk(disband.querySelector(".ex2e-card__label"), "no action caption");

      const signalText = game.i18n.format("EX2E.SignalUnitsResult", { relays: 3 });
      const signal = await cc2cUnitAction("signal", { signalText });
      assert.equal(signal.querySelector(".ex2e-card__label").textContent, game.i18n.localize("EX2E.ActionSignal"));
      assert.equal(signal.querySelector(".ex2e-card__description")?.textContent, signalText);
      assert.notOk(signal.querySelector(".dice-results"), "no dice");
      assert.notOk(signal.querySelector(".ex2e-card__banner"), "no outcome banner");
    });

    it("[CHAT-FAMILY-19] unit action Merge failure and Exhaustion fatigue: failure + warning banners", async () => {
      const merge = await cc2cUnitAction("merge", {
        success: false, defenderName: "QC2 Other", targetPool: 3, targetSuccesses: 1,
        targetDiceDetails: [cc2cDie(4)], resultMagnitude: 6,
      });
      assert.equal(merge.querySelectorAll(".dice-results").length, 2, "both units' dice");
      assert.include(merge.textContent, "QC2 Other");
      assert.equal(merge.querySelector(".ex2e-card__banner--failure .ex2e-card__banner-text")?.textContent,
        game.i18n.localize("EX2E.MergeFail"));
      assert.equal(merge.querySelector(".ex2e-card__banner--warning .ex2e-card__banner-text")?.textContent,
        game.i18n.localize("EX2E.UnitHesitates"));

      const exh = await cc2cUnitAction("exhaustion", {
        success: false, enduranceBefore: 1, enduranceAfter: 0, nowFatigued: true,
      });
      assert.equal(exh.querySelector(".ex2e-card__banner--failure .ex2e-card__banner-text")?.textContent,
        game.i18n.localize("EX2E.ExhaustionFailed"));
      assert.equal(exh.querySelector(".ex2e-card__banner--warning .ex2e-card__banner-text")?.textContent,
        game.i18n.localize("EX2E.ExhaustionFatigued"));
      assert.include(exh.querySelector(".ex2e-card__kv").textContent, "1 → 0");
    });

    it("[CHAT-FAMILY-20] mass guard card: combat family, one chip per name, names escaped", async () => {
      const el = await renderToElement(TPL("mass-guard-card"), { names: ["QC2 Guard A", "QC2 <Guard> B"] });
      const card = el.querySelector(":scope > .ex2e-card");
      assert.ok(card?.classList.contains("ex2e-card--combat"), "combat family");
      assert.ok(card.classList.contains("ex2e-mass-guard-card"), "old root class kept through cardClass");
      assert.equal(card.querySelector(".ex2e-card__title").textContent, game.i18n.localize("EX2E.MassGuardCardTitle"));
      const chips = [...card.querySelectorAll(".mass-guard-list .ex2e-card__chip")].map(c => c.textContent);
      assert.deepEqual(chips, ["QC2 Guard A", "QC2 <Guard> B"], "names rendered as text");
      assert.notOk(card.querySelector(".mass-guard-list guard"), "no injected element");
      assert.notOk(card.querySelector("button"), "no buttons");
    });

    // ── Task 5: sorcery cards ────────────────────────────────────────────

    it("[CHAT-FAMILY-21] spell attack, single target hit: sorcery card, Hit banner, 0 damage still shown", async () => {
      const root = await renderToElement(TPL("spell-attack-result"), {
        actorName: "Q Caster", spellName: "Q Lightning", pool: 7, successes: 5,
        areaLabel: null, isAoe: false,
        targetResults: [{ targetName: "Q Target", hit: true, hitDV: 3, damageSuccesses: 0, postSoakPool: 4 }],
        targetName: "Q Target", hit: true, hitDV: 3, damageSuccesses: 0,
        rawDamage: 6, soak: 2, postSoakPool: 4,
        damageTypeLabel: "Lethal", ignoresArmor: true,
      });
      const card = root.querySelector(".ex2e-card");
      assert.ok(card?.classList.contains("ex2e-card--sorcery"), "sorcery family");
      assert.ok(card.classList.contains("ex2e-spell-attack-card"), "old root class kept");
      assert.equal(card.querySelector(".ex2e-card__title")?.textContent, "Q Lightning");
      assert.equal(card.querySelector(".ex2e-card__subtitle")?.textContent, "Q Caster");
      assert.include(card.textContent, "Q Target");
      const banner = card.querySelector(".ex2e-card__banner--success");
      assert.ok(banner, "Hit banner");
      assert.include(banner.textContent, `${game.i18n.localize("EX2E.DV")} 3`);
      assert.include(card.textContent, "0 Lethal", "a hit with 0 damage successes still shows its damage");
      assert.ok(card.querySelector(".ex2e-card__note--accent"), "ignores-armor note");
      assert.equal(card.querySelectorAll("button").length, 0, "no buttons");
      assert.notOk(root.querySelector(".ex2e-roll-card, .spell-cast-summary"), "old markup gone");
    });

    it("[CHAT-FAMILY-22] spell attack, single target miss: failure banner, no damage row", async () => {
      const root = await renderToElement(TPL("spell-attack-result"), {
        actorName: "Q Caster", spellName: "Q Lightning", pool: 7, successes: 2,
        areaLabel: null, isAoe: false,
        targetResults: [{ targetName: "Q Target", hit: false, hitDV: 4, damageSuccesses: null }],
        targetName: "Q Target", hit: false, hitDV: 4, damageSuccesses: null,
        damageTypeLabel: "Lethal", ignoresArmor: false,
      });
      const card = root.querySelector(".ex2e-card");
      assert.ok(card.querySelector(".ex2e-card__banner--failure"), "Miss banner");
      assert.notOk(card.querySelector(".ex2e-card__banner--success"));
      assert.notInclude(card.textContent, "Lethal", "no damage on a miss");
      assert.notOk(card.querySelector(".ex2e-card__note--accent"), "no ignores-armor note");
    });

    it("[CHAT-FAMILY-23] spell attack, area: one row per target, no banner, empty list shows the hint", async () => {
      const ctx = {
        actorName: "Q Caster", spellName: "Q Firestorm", pool: 9, successes: 4,
        areaLabel: "Circle — 5 yards", isAoe: true,
        targetResults: [
          { targetName: "Q Alpha", hit: true,  hitDV: 2, damageSuccesses: 3, postSoakPool: 4 },
          { targetName: "Q Beta",  hit: false, hitDV: 6, damageSuccesses: null },
        ],
        targetName: "Q Alpha", hit: true, hitDV: 2, damageSuccesses: 3,
        rawDamage: 6, soak: 2, postSoakPool: 4,
        damageTypeLabel: "Bashing", ignoresArmor: false,
      };
      const root = await renderToElement(TPL("spell-attack-result"), ctx);
      const rows = root.querySelectorAll(".spell-attack-target-row");
      assert.equal(rows.length, 2, "one row per target");
      assert.include(rows[0].textContent, "Q Alpha");
      assert.include(rows[0].textContent, "3 Bashing");
      assert.include(rows[1].textContent, game.i18n.localize("EX2E.Miss"));
      assert.notInclude(rows[1].textContent, "Bashing");
      assert.include(root.textContent, "Circle — 5 yards", "area label shown");
      assert.notOk(root.querySelector(".ex2e-card__banner"), "area results live in the rows");

      const empty = await renderToElement(TPL("spell-attack-result"), { ...ctx, targetResults: [] });
      assert.equal(empty.querySelectorAll(".spell-attack-target-row").length, 0);
      assert.include(empty.textContent, game.i18n.localize("EX2E.SpellAttackNoTargets"));
    });

    it("[CHAT-FAMILY-24] demon summon: bound and failed banners, title falls back without a spell", async () => {
      const base = {
        actorName: "Q Caster", spellName: "", demonName: "Q Vulthir", circleLabel: "First Circle",
        pool: 6, successes: 4, difficulty: 3,
      };
      const bound = await renderToElement(TPL("demon-summon-result"), {
        ...base, outcomeText: "Q Vulthir is bound for 1 month.", bound: true,
      });
      const card = bound.querySelector(".ex2e-card");
      assert.ok(card?.classList.contains("ex2e-card--sorcery"), "sorcery family");
      assert.notOk(card.classList.contains("ex2e-spell-cast-card"), "old spell-cast root class dropped");
      assert.ok(card.classList.contains("ex2e-demon-summon-card"), "own class");
      assert.equal(card.querySelector(".ex2e-card__title")?.textContent, game.i18n.localize("EX2E.DemonSummonSetupTitle"));
      assert.equal(card.querySelector(".ex2e-card__subtitle")?.textContent, "Q Caster");
      assert.include(card.textContent, "Q Vulthir");
      assert.include(card.textContent, "First Circle");
      assert.include(card.textContent, "4 / 3");
      assert.ok(card.querySelector(".ex2e-card__banner--success"), "bound = success");
      assert.equal(card.querySelector(".ex2e-card__banner-detail")?.textContent, "Q Vulthir is bound for 1 month.");
      assert.notOk(bound.querySelector(".spell-cast-summary, [style]"), "old markup and inline styles gone");
      assert.equal(card.querySelectorAll("button").length, 0, "no buttons");

      const failed = await renderToElement(TPL("demon-summon-result"), {
        ...base, spellName: "Q Summon Spell", successes: 1, outcomeText: "The demon resisted binding.", bound: false,
      });
      assert.ok(failed.querySelector(".ex2e-card__banner--failure"), "failed = failure");
      assert.equal(failed.querySelector(".ex2e-card__title")?.textContent, "Q Summon Spell");
      assert.equal(failed.querySelector(".ex2e-card__banner--failure .ex2e-card__banner-text")?.textContent,
        game.i18n.localize("EX2E.CardNotBound"), "failed banner reads Not Bound");
      assert.isNull(failed.querySelector(".ex2e-card__banner--botch"), "no botch banner on a plain failure");
    });

    it("[CHAT-FAMILY-25] ghost summon: rounds row, caster win = success, ghost win = failure", async () => {
      const base = { actorName: "Q Caster", spellName: "Q Call the Dead", ghostName: "Q Shade", totalRounds: 3 };
      const won = await renderToElement(TPL("ghost-summon-result"), {
        ...base, outcome: "caster", outcomeText: "Q Shade is bound for 6 weeks.",
      });
      const card = won.querySelector(".ex2e-card");
      assert.ok(card?.classList.contains("ex2e-card--sorcery"), "sorcery family");
      assert.ok(card.classList.contains("ex2e-ghost-summon-card"), "own class");
      assert.equal(card.querySelector(".ex2e-card__title")?.textContent, "Q Call the Dead");
      assert.include(card.textContent, "Q Shade");
      const roundsRow = Array.from(card.querySelectorAll(".ex2e-card__kv"))
        .find(r => r.textContent.includes(game.i18n.localize("EX2E.CardRounds")));
      assert.ok(roundsRow, "rounds row is localized");
      assert.include(roundsRow.textContent, "3");
      assert.ok(card.querySelector(".ex2e-card__banner--success"));
      assert.equal(card.querySelector(".ex2e-card__banner-detail")?.textContent, "Q Shade is bound for 6 weeks.");

      const lost = await renderToElement(TPL("ghost-summon-result"), {
        ...base, outcome: "ghost", outcomeText: "The ghost overcame Q Caster's will.",
      });
      assert.ok(lost.querySelector(".ex2e-card__banner--failure"), "ghost win = failure");
    });

    // Fails if: rollProcedure stops posting the sorcery card, picks the wrong outcome banner for a pinned success/botch roll, or shows the effect text on a botch
    it("[CHAT-FAMILY-26] thaumaturgy (real path): rollProcedure posts a sorcery card with one outcome banner", async () => {
      const { rollProcedure } = await import("../../../module/rolls/thaumaturgy.mjs");
      const actor = await createTempCharacter({ name: "Q-CC2D-Thaum" });
      await actor.createEmbeddedDocuments("Item", [
        { name: "Q Alchemy Art", type: "thaum-art", system: { artName: "Q Alchemy", degree: 3 } },
        { name: "Q Procedure", type: "procedure", system: {
          art: "Q Alchemy", minDegree: 1, attribute: "intelligence", difficulty: 1,
          castingTime: "one hour", description: "<p>Q effect text</p>",
        } },
      ]);
      const proc = actor.items.find(i => i.type === "procedure");
      // Pin the roll so each run checks the same branches (rollProcedure compares
      // successes with the procedure difficulty, 1 here).
      const origRollPool = ExaltedRoll.rollPool;
      cleanupOnAfter(() => { ExaltedRoll.rollPool = origRollPool; });
      const postedCard = async (stub) => {
        ExaltedRoll.rollPool = async () => stub;
        // Messages leak across tests: look only at messages created by this call.
        const before = new Set(game.messages.keys());
        const result = await rollProcedure(actor, proc);
        assert.ok(result, "the procedure rolled");
        const msg = await waitFor(() => game.messages.find(m => !before.has(m.id) && m.content.includes("thaumaturgy-result")));
        return waitFor(() => document.querySelector(`[data-message-id="${msg.id}"] .ex2e-card.thaumaturgy-result`));
      };

      const card = await postedCard({ successes: 3, botch: false });
      assert.ok(card.classList.contains("ex2e-card--sorcery"), "sorcery family");
      assert.equal(card.querySelector(".ex2e-card__title")?.textContent, "Q Procedure");
      assert.include(card.textContent, "Q Alchemy");
      assert.include(card.textContent, game.i18n.localize("EX2E.AttrIntelligence"));
      assert.equal(card.querySelectorAll(".ex2e-card__banner").length, 1, "exactly one outcome banner");
      assert.ok(card.querySelector(".ex2e-card__banner--success"), "3 successes vs difficulty 1: success banner");
      assert.include(card.querySelector(".ex2e-card__description")?.textContent ?? "", "Q effect text");

      const botched = await postedCard({ successes: 0, botch: true });
      assert.equal(botched.querySelectorAll(".ex2e-card__banner").length, 1, "exactly one outcome banner");
      assert.ok(botched.querySelector(".ex2e-card__banner--botch"), "0 successes + botch: botch banner");
      assert.notOk(botched.querySelector(".ex2e-card__description"), "no effect on a failed procedure");
    });

    it("[CHAT-FAMILY-27] thaumaturgy branches: botch and failure banners, no empty effect section", async () => {
      const base = {
        procedureName: "Q Procedure", art: "Q Alchemy", artDegree: 2, attribute: "wits",
        difficulty: 3, effectText: "<p>Q effect</p>",
      };
      const botch = await renderToElement(TPL("thaumaturgy-result"), { ...base, successes: 0, success: false, botch: true });
      assert.ok(botch.querySelector(".ex2e-card__banner--botch"), "botch banner");
      assert.equal(botch.querySelector(".ex2e-card__banner-detail")?.textContent, game.i18n.localize("EX2E.ThaummBotch"));
      assert.notOk(botch.querySelector(".ex2e-card__description"));

      const fail = await renderToElement(TPL("thaumaturgy-result"), { ...base, successes: 2, success: false, botch: false });
      assert.ok(fail.querySelector(".ex2e-card__banner--failure"), "failure banner");
      assert.include(fail.querySelector(".ex2e-card__banner-text")?.textContent ?? "", "2");

      const bare = await renderToElement(TPL("thaumaturgy-result"), { ...base, successes: 4, success: true, botch: false, effectText: "" });
      assert.ok(bare.querySelector(".ex2e-card__banner--success"), "success banner");
      assert.notOk(bare.querySelector(".ex2e-card__description"), "empty effect text renders no section");
      assert.include(bare.textContent, game.i18n.localize("EX2E.AttrWits"));
    });

    it("[CHAT-FAMILY-28] Limit Break card (real path): anima family, two equal choices, then a result banner", async () => {
      const { _limitBreakPending } = await import("../../../module/hooks/actor-lifecycle.mjs");
      const { _resolveLimitBreak } = await import("../../../module/hooks/chat-cards.mjs");
      const actor = await createTempCharacter({ name: "Q CC2-E Limit" });
      await actor.update({
        "system.exaltType":                "solar",
        "system.virtues.compassion.value": 3,
        "system.willpower.max":            10,
        "system.willpower.value":          5,
      });
      await actor.createEmbeddedDocuments("Item", [{
        name: "Q Torment", type: "virtueflaw",
        system: { baseVirtue: "compassion", description: "<p>Q flaw text</p>" },
      }]);
      let msg = null;
      try {
        await actor.update({ "system.limit": 10 });
        msg = await waitFor(() => Array.from(game.messages.values()).reverse()
          .find(m => m.flags?.exalted2e?.limitBreak?.actorId === actor.id));
        const sel  = `[data-message-id="${msg.id}"]`;
        const card = await waitFor(() => document.querySelector(`${sel} .ex2e-card`));
        assert.ok(card.classList.contains("ex2e-card--anima"), "anima family");
        assert.ok(card.classList.contains("ex2e-limit-break-card"), "old root class kept for the handler");
        assert.equal(card.querySelector(".ex2e-card__title")?.textContent, game.i18n.localize("EX2E.LimitBreak"));
        assert.equal(card.querySelector(".ex2e-card__subtitle")?.textContent, actor.name);
        assert.include(card.querySelector(".ex2e-card__description")?.textContent ?? "", "Q flaw text");
        assert.ok(card.querySelector("[data-action='limitBreakFull'].ex2e-btn"), "Full Break button");
        assert.ok(card.querySelector("[data-action='limitBreakPartial'].ex2e-btn"), "Partial Control button");
        assert.equal(card.querySelectorAll(".ex2e-btn--primary").length, 0, "two equal choices: no primary");
        assert.notOk(card.querySelector(".btn-roll"), "no old pill buttons");

        await _resolveLimitBreak(msg, "full");
        const banner = await waitFor(() => document.querySelector(`${sel} .ex2e-card__banner--success`));
        assert.include(banner.textContent, "3", "Full Break banner names the WP regained");
        assert.notOk(document.querySelector(`${sel} [data-action='limitBreakFull']`), "choice buttons gone once resolved");
      } finally {
        _limitBreakPending.delete(actor.id);
        await msg?.delete();
      }
    });

    it("[CHAT-FAMILY-29] Limit Break card: no-flaw note and Partial Control banner", async () => {
      const noFlaw = await renderToElement(TPL("limit-break-card"), {
        actor: { name: "Q No Flaw" }, virtueFlaw: null, virtueRating: 0,
        enrichedDescription: "", resolved: false, choice: null, localizedVirtue: "",
      });
      const card = noFlaw.querySelector(".ex2e-card.ex2e-card--anima.ex2e-limit-break-card");
      assert.ok(card, "anima shell with the old root class");
      assert.include(card.querySelector(".ex2e-card__note")?.textContent ?? "", game.i18n.localize("EX2E.LimitBreakNoFlaw"));
      assert.equal(card.querySelectorAll("button").length, 0, "no choice without a flaw");

      const partial = await renderToElement(TPL("limit-break-card"), {
        actor: { name: "Q Partial" }, virtueFlaw: { name: "Q Flaw" }, virtueRating: 2,
        enrichedDescription: "<p>x</p>", resolved: true, choice: "partial", localizedVirtue: "Valor",
      });
      assert.equal(partial.querySelector(".ex2e-card__banner--info .ex2e-card__banner-text")?.textContent,
        game.i18n.localize("EX2E.LimitBreakResolvedPartial"));
      assert.equal(partial.querySelector(".ex2e-card__kv > :last-child")?.textContent, "Valor 2");
      assert.equal(partial.querySelectorAll("button").length, 0, "no buttons once resolved");
    });

    it("[CHAT-FAMILY-30] Act of Villainy card: anima family, one kv per virtue, Roll is the primary", async () => {
      const ctx = {
        actorName: "Q Villain",
        selectedVirtues: [
          { key: "compassion", label: "EX2E.VirtueCompassion", value: 3 },
          { key: "valor",      label: "EX2E.VirtueValor",      value: 2 },
        ],
        stunt: 1, pool: 5, rolled: false,
      };
      const el   = await renderToElement(TPL("act-of-villainy-card"), ctx);
      const card = el.querySelector(".ex2e-card");
      assert.ok(card.classList.contains("ex2e-card--anima"), "anima family");
      assert.ok(card.classList.contains("ex2e-act-of-villainy-card"), "old root class kept for the handler");
      assert.equal(card.querySelector(".ex2e-card__title")?.textContent, game.i18n.localize("EX2E.SplatActOfVillainy"));
      assert.equal(card.querySelector(".ex2e-card__subtitle")?.textContent, "Q Villain");
      const rows = [...card.querySelectorAll(".ex2e-card__kv")].map(r => r.textContent.trim());
      assert.equal(rows.length, 4, "two virtues + stunt + pool");
      assert.include(rows[0], game.i18n.localize("EX2E.VirtueCompassion"));
      assert.include(rows[3], "5", "pool row");
      const btn = card.querySelector("[data-action='rollActOfVillainy']");
      assert.ok(btn?.classList.contains("ex2e-btn") && btn.classList.contains("ex2e-btn--primary"), "Roll is the primary button");
      assert.equal(card.querySelectorAll(".ex2e-btn--primary").length, 1, "one primary per card");

      const rolled = await renderToElement(TPL("act-of-villainy-card"), { ...ctx, stunt: 0, rolled: true });
      assert.notOk(rolled.querySelector("[data-action='rollActOfVillainy']"), "no Roll button once rolled");
      assert.equal(rolled.querySelectorAll(".ex2e-card__kv").length, 3, "stunt row hidden at 0");
      assert.equal(rolled.querySelector(".ex2e-card__banner--info .ex2e-card__banner-text")?.textContent,
        game.i18n.localize("EX2E.Rolled"));
    });

    it("[CHAT-FAMILY-31] Greater Sign card (real path): charm family, caste icon, Reverse disables the button", async () => {
      const actor = await createTempCharacter({ name: "Q CC2-E Sign" });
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
        name: "Q Greater Sign", type: "animapower",
        system: { exaltType: "sidereal", caste: "journeys", isGreaterSign: true, active: false },
      }]);
      const { _activateGreaterSign } = await import("../../../module/sheets/actor/character-sheet.mjs");
      let msg = null;
      try {
        assert.isTrue(await _activateGreaterSign(actor, item), "activation succeeded");
        msg = await waitFor(() => Array.from(game.messages.values()).reverse()
          .find(m => m.flags?.exalted2e?.signActivation?.itemId === item.id));
        const sel  = `[data-message-id="${msg.id}"]`;
        const card = await waitFor(() => document.querySelector(`${sel} .ex2e-card`));
        assert.ok(card.classList.contains("ex2e-card--charm"), "charm family");
        assert.ok(card.classList.contains("sign-activation-card"), "old root class kept");
        assert.equal(card.querySelector(".ex2e-card__title")?.textContent, "Q Greater Sign");
        assert.ok(card.querySelector(".ex2e-card__icon i.fa-solid.fa-route"), "journeys caste icon in the header");
        assert.include(card.querySelector(".ex2e-card__note")?.textContent ?? "", game.i18n.localize("EX2E.GreaterSignMotesSpent"));
        const btn = card.querySelector(".btn-reverse-sign");
        assert.ok(btn?.classList.contains("ex2e-btn"), "Reverse is an ex2e-btn");
        assert.equal(card.querySelectorAll(".ex2e-btn--primary").length, 0, "Reverse is not a primary");

        btn.click();
        await waitFor(() => game.messages.get(msg.id)?.flags?.exalted2e?.signActivation?.reversed);
        const reversedText = game.i18n.localize("EX2E.GreaterSignReversed");
        const done = await waitFor(() => {
          const b = document.querySelector(`${sel} .btn-reverse-sign`);
          return b?.disabled && b.textContent.includes(reversedText) ? b : null;
        });
        assert.ok(done, "re-rendered Reverse button is disabled and says Reversed");
        assert.ok(done.classList.contains("is-reversed"), "reversed button uses the done style (Step 11)");

        const stored = document.createElement("div");
        stored.innerHTML = game.messages.get(msg.id).content;
        const storedBtn = stored.querySelector(".btn-reverse-sign");
        assert.isTrue(storedBtn.disabled, "stored button is disabled");
        assert.isTrue(storedBtn.classList.contains("is-reversed"), "stored button has the reversed style");
        assert.include(storedBtn.textContent, reversedText, "stored button says Reversed");
        assert.notOk(stored.querySelector(".fa-rotate-left"), "no active Reverse button left in the content");
        assert.ok(stored.querySelector(".ex2e-card__icon i.fa-route"), "caste icon kept");
        assert.isFalse(actor.items.get(item.id).system.active, "sign is inactive after Reverse");
      } finally {
        await msg?.delete();
      }
    });

    it("[CHAT-FAMILY-32] Resonance eruption card: anima family, actor portrait, eruption level kv", async () => {
      const el = await renderToElement(TPL("resonance-eruption-card"), {
        actor: { name: "Q Abyssal", img: "icons/svg/mystery-man.svg" }, essenceLevel: 3,
      });
      const card = el.querySelector(".ex2e-card");
      assert.ok(card.classList.contains("ex2e-card--anima"), "anima family");
      assert.ok(card.classList.contains("resonance-eruption-card"), "old root class kept");
      assert.equal(card.querySelector(".ex2e-card__icon img")?.getAttribute("src"), "icons/svg/mystery-man.svg");
      assert.equal(card.querySelector(".ex2e-card__title")?.textContent, game.i18n.localize("EX2E.ResonanceEruption"));
      assert.equal(card.querySelector(".ex2e-card__subtitle")?.textContent, "Q Abyssal");
      assert.equal(card.querySelector(".ex2e-card__kv > :last-child")?.textContent, "3");
      assert.equal(card.querySelectorAll("button").length, 0, "no buttons");
    });

    it("[CHAT-FAMILY-33] Resplendency card: charm family, college and keyword note, Endurance ledger", async () => {
      const ctx = {
        actorName: "Q Sidereal", name: "Q Power",
        college: game.i18n.localize("EX2E.CollegeTheCaptain"),
        enduranceSpent: 2, enduranceLeft: 3, paradoxGained: 1,
        keyword: "Obvious", description: "<p>Q power text</p>",
      };
      const el   = await renderToElement(TPL("resplendency-activation"), ctx);
      const card = el.querySelector(".ex2e-card");
      assert.ok(card.classList.contains("ex2e-card--charm"), "charm family");
      assert.ok(card.classList.contains("resplendency-card"), "old root class kept");
      assert.equal(card.querySelector(".ex2e-card__title")?.textContent, "Q Power");
      assert.include(card.querySelector(".ex2e-card__subtitle")?.textContent ?? "", "Q Sidereal");
      const note = card.querySelector(".ex2e-card__note")?.textContent ?? "";
      assert.include(note, game.i18n.localize("EX2E.CollegeTheCaptain"));
      assert.include(note, "Obvious");
      assert.equal(card.querySelectorAll(".ex2e-card__kv").length, 3, "spent + left + paradox");
      assert.ok(card.querySelector(".ex2e-card__description p"), "description HTML kept");
      assert.equal(card.querySelectorAll("button").length, 0, "no buttons");

      const noParadox = await renderToElement(TPL("resplendency-activation"), { ...ctx, paradoxGained: 0, keyword: "", description: "" });
      assert.equal(noParadox.querySelectorAll(".ex2e-card__kv").length, 2, "paradox row hidden at 0");
      assert.notOk(noParadox.querySelector(".ex2e-card__description"), "no empty description");
    });

    it("[CHAT-FAMILY-34] Resplendent Paradox card: anima family, trigger lines, Pattern Bite warning", async () => {
      const ctx = {
        actorName: "Q Sidereal", identity: "Captain",
        triggerLabels: ["EX2E.RParadoxOutOfCharacter", "EX2E.RParadoxConfusingOther"],
        dice: 4, gained: 2, total: 10, patternBite: true,
      };
      const el   = await renderToElement(TPL("resplendent-paradox"), ctx);
      const card = el.querySelector(".ex2e-card");
      assert.ok(card.classList.contains("ex2e-card--anima"), "anima family");
      assert.ok(card.classList.contains("resplendent-paradox-card"), "old root class kept");
      assert.equal(card.querySelector(".ex2e-card__title")?.textContent, game.i18n.localize("EX2E.ResplendentParadoxFlavor"));
      const notes = [...card.querySelectorAll(".ex2e-card__note")].map(n => n.textContent);
      assert.deepEqual(notes, [
        game.i18n.localize("EX2E.RParadoxOutOfCharacter"),
        game.i18n.localize("EX2E.RParadoxConfusingOther"),
      ]);
      const rows = [...card.querySelectorAll(".ex2e-card__kv > :last-child")].map(v => v.textContent);
      assert.deepEqual(rows, ["Captain", "4", "2", "10/10"]);
      assert.equal(card.querySelector(".ex2e-card__banner--warning .ex2e-card__banner-text")?.textContent,
        game.i18n.localize("EX2E.PatternBite"));

      const calm = await renderToElement(TPL("resplendent-paradox"), { ...ctx, identity: "", triggerLabels: [], total: 5, patternBite: false });
      assert.notOk(calm.querySelector(".ex2e-card__banner"), "no banner below 10");
      assert.notOk(calm.querySelector(".ex2e-card__label"), "no Triggers section without triggers");
      assert.equal(calm.querySelectorAll(".ex2e-card__kv").length, 3, "identity row hidden when empty");
    });

    // ── Task 7: GM alerts and the rest ──────────────────────────────────────
    it("[CHAT-FAMILY-35] Blasphemy alert (real path): gm family, GM badge, Roll Sensing hook data", async () => {
      const actor = await createTempCharacter({ name: "Q-CC2F-Infernal" });
      await actor.update({ "system.essence.value": 3 });
      const { postBlasphemyAlert } = await import("../../../module/rolls/blasphemy.mjs");
      await postBlasphemyAlert(actor, { name: "Q CC2F Blasphemy Charm", img: "icons/svg/fire.svg" });
      const msg = await waitFor(() => Array.from(game.messages.values())
        .find(m => m.speaker?.actor === actor.id && m.content.includes("blasphemy-alert")));
      assert.ok(msg.whisper.length > 0, "whispered to the GMs");
      const card = await waitFor(() => document.querySelector(`[data-message-id="${msg.id}"] .ex2e-card`));
      assert.ok(card.classList.contains("ex2e-card--gm"), "gm family");
      assert.ok(card.classList.contains("blasphemy-alert"), "old root class kept via cardClass");
      assert.equal(card.querySelector(".ex2e-card__title")?.textContent, game.i18n.localize("EX2E.BlasphemyAlertHeader"));
      assert.equal(card.querySelector(".ex2e-card__subtitle")?.textContent, actor.name);
      assert.ok(card.querySelector(".ex2e-card__gm"), "GM badge shown");
      assert.include(card.querySelector(".blasphemy-row")?.textContent, "Q CC2F Blasphemy Charm");
      assert.include(card.querySelector(".blasphemy-difficulty")?.textContent, "7", "difficulty = 10 - Essence 3");
      const btn = card.querySelector("[data-action='rollBlasphemySensing']");
      assert.ok(btn?.classList.contains("ex2e-btn"), "Roll Sensing is an .ex2e-btn");
      assert.equal(btn.type, "button");
      assert.equal(btn.dataset.infernalId, actor.id);
      assert.equal(btn.dataset.essence, "3");
      assert.isAtMost(card.querySelectorAll(".ex2e-btn--primary").length, 1);
    });

    it("[CHAT-FAMILY-36] Gremlin Syndrome alert (real path): gm family, badge, Convert still resolves", async () => {
      const actor = await createTempCharacter({ name: "Q-CC2F-Gremlin" });
      const { postGremlinAlert } = await import("../../../module/combat/gremlin-syndrome.mjs");
      await postGremlinAlert(actor);
      const msg = await waitFor(() => Array.from(game.messages.values())
        .find(m => m.flags?.exalted2e?.gremlinSyndrome?.actorId === actor.id));
      assert.ok(msg.whisper.length > 0, "whispered to the GMs");
      const card = await waitFor(() => document.querySelector(`[data-message-id="${msg.id}"] .ex2e-card`));
      assert.ok(card.classList.contains("ex2e-card--gm"), "gm family");
      assert.ok(card.classList.contains("gremlin-syndrome-card"), "old root class kept via cardClass");
      assert.ok(card.querySelector(".ex2e-card__gm"), "GM badge shown");
      assert.equal(card.querySelector(".ex2e-card__title")?.textContent, game.i18n.localize("EX2E.GremlinSyndromeAlertHeader"));
      assert.include(card.textContent, actor.name, "body names the actor");
      const btn = card.querySelector("[data-action='gremlinConvert']");
      assert.ok(btn?.classList.contains("ex2e-btn"), "Convert is an .ex2e-btn");
      assert.ok(btn.classList.contains("ex2e-btn--danger"), "Convert is a danger button");
      assert.equal(btn.dataset.actorId, actor.id);
      assert.isFalse(btn.disabled, "enabled for the GM before resolve");
      // The temp actor has no tokens, so the click only sets the flag and posts a notice.
      btn.click();
      await waitFor(() => game.messages.get(msg.id)?.flags?.exalted2e?.gremlinSyndrome?.resolved === true);
      const again = await waitFor(() => {
        const b = document.querySelector(`[data-message-id="${msg.id}"] [data-action='gremlinConvert']`);
        return b?.disabled ? b : null;
      });
      assert.ok(again, "button is disabled after the re-render of a resolved card");
    });

    it("[CHAT-FAMILY-37] GM roll pool card: roll family, no badge, results rows keep their hooks", async () => {
      const el = await renderToElement(TPL("gm-roll-pool-card"), {
        description: "Q climb the wall", traits: ["strength", "athletics"],
        traitLabels: ["Strength", "Athletics"], traitList: "Strength + Athletics", difficulty: 2,
        rolls: [
          { actorId: "a1", actorName: "Q Alpha", successes: 3, pass: true },
          { actorId: "a2", actorName: "Q Beta",  successes: 1, pass: false },
        ],
      });
      const card = el.querySelector(".ex2e-card");
      assert.ok(card?.classList.contains("ex2e-card--roll"), "roll family");
      assert.ok(card.classList.contains("gm-roll-pool-card"), "old root class kept via cardClass");
      assert.isNull(card.querySelector(".ex2e-card__gm"), "no GM badge on a public card");
      assert.equal(card.querySelector(".ex2e-card__title")?.textContent, "Q climb the wall");
      assert.include(card.textContent, "Strength + Athletics");
      const rows = card.querySelectorAll(".gm-roll-result");
      assert.equal(rows.length, 2);
      assert.equal(rows[0].querySelector(".roller-name")?.textContent, "Q Alpha");
      assert.ok(rows[0].classList.contains("success") && rows[1].classList.contains("failure"));
      assert.include(rows[0].querySelector(".roll-successes")?.textContent, "3");
      assert.include(rows[1].querySelector(".pass-fail-label")?.textContent, game.i18n.localize("EX2E.Fail"));
      const btn = card.querySelector(".btn-gm-pool-roll");
      assert.ok(btn?.classList.contains("ex2e-btn") && btn.classList.contains("ex2e-btn--primary"));
      assert.equal(btn.type, "button");
      assert.equal(card.querySelectorAll(".ex2e-btn--primary").length, 1);
    });

    it("[CHAT-FAMILY-38] GM roll pool card: empty description falls back to the dialog title, no results section", async () => {
      const el = await renderToElement(TPL("gm-roll-pool-card"), {
        description: "", traits: ["wits"], traitLabels: ["Wits"], traitList: "Wits", difficulty: 1, rolls: [],
      });
      const card = el.querySelector(".ex2e-card");
      assert.equal(card.querySelector(".ex2e-card__title")?.textContent, game.i18n.localize("EX2E.GmRollPool"));
      assert.equal(card.querySelectorAll(".gm-roll-result").length, 0);
      assert.equal(card.querySelectorAll(".ex2e-card__label").length, 0, "no Results label without rolls");
      assert.ok(card.querySelector(".btn-gm-pool-roll"), "Roll button present");
    });

    it("[CHAT-FAMILY-39] manse card (real path): destroyed manse posts a roll-family card with a warning banner", async () => {
      const before = new Set(game.messages.map(m => m.id));
      try {
        const actor = await createTempCharacter({ name: "Q-CC2F-Manse" });
        const [bg] = await actor.createEmbeddedDocuments("Item", [{ name: "Q CC2F Demesne", type: "background", system: { value: 1, backgroundType: "manse" } }]);
        const [manse] = await actor.createEmbeddedDocuments("Item", [{ name: "Q CC2F Manse", type: "manse", system: { backgroundId: bg.id, fragility: 0, powers: [] } }]);
        const { applyManseDamage } = await import("../../../module/combat/manse-construction.mjs");
        // Same setup as [MC-1]: rating 1, 50 damage -> one Power Failure and a destroyed card.
        await applyManseDamage(manse, 50);
        const destroyedTitle = game.i18n.localize("EX2E.ManseDestroyedTitle");
        const msg = await waitFor(() => Array.from(game.messages.values())
          .find(m => m.speaker?.actor === actor.id && m.content.includes("manse-construction-card") && m.content.includes(destroyedTitle)));
        const card = await waitFor(() => document.querySelector(`[data-message-id="${msg.id}"] .ex2e-card`));
        assert.ok(card.classList.contains("ex2e-card--roll"), "roll family");
        assert.ok(card.classList.contains("manse-construction-card"), "old root class kept via cardClass");
        assert.isNull(card.querySelector(".ex2e-card__gm"), "public card: no GM badge");
        assert.equal(card.querySelector(".ex2e-card__title")?.textContent, destroyedTitle);
        assert.equal(card.querySelector(".ex2e-card__subtitle")?.textContent, `${manse.name} · ${actor.name}`);
        assert.include(card.querySelector(".ex2e-card__section")?.textContent, game.i18n.localize("EX2E.ManseDestroyed"));
        const banner = card.querySelector(".ex2e-card__banner--warning .ex2e-card__banner-text");
        assert.equal(banner?.textContent, game.i18n.localize("EX2E.ManseEssenceBuildup"));
        assert.equal(card.querySelectorAll("button").length, 0, "manse card has no buttons");
        const failure = Array.from(game.messages.values()).find(m => m.speaker?.actor === actor.id
          && m.content.includes(game.i18n.localize("EX2E.MansePowerFailureTitle")));
        assert.ok(failure, "power failure card posted");
        assert.include(failure.content, manse.name, "power failure card names the manse too");
      } finally {
        await deleteNewMessages(before);
      }
    });

    it("[CHAT-FAMILY-40] manse card: botched capping shows only the warning banner", async () => {
      const el = await renderToElement(TPL("manse-construction-card"), {
        actorName: "Q Builder", title: game.i18n.localize("EX2E.ManseCappingTitle"),
        lines: [], warning: game.i18n.localize("EX2E.ManseCappingBotch"),
      });
      const card = el.querySelector(".ex2e-card");
      assert.equal(card.querySelectorAll(".ex2e-card__section").length, 0, "no empty Result section");
      assert.ok(card.querySelector(".ex2e-card__banner--warning"), "warning banner");
    });
  });
}
