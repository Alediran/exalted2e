// tests/quench/chat-cards/shell.mjs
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

/** Render a chat template to a detached element for structure checks. */
async function renderToElement(path, context) {
  const html = await foundry.applications.handlebars.renderTemplate(path, context);
  const div = document.createElement("div");
  div.innerHTML = html;
  return div;
}
const ATTACK_TPL = "systems/exalted2e/templates/chat/attack-result.hbs";
const SOCIAL_TPL = "systems/exalted2e/templates/chat/social-attack-card.hbs";

export function registerChatCardShell(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Chat card shell (Phase 1 cards)", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    it("[CHAT-SHELL-01] generic roll renders as a roll-family card with a banner", async () => {
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      const msg = await new ExaltedRoll({ pool: 4, flavor: "Q CCS roll" }).toMessage({});
      const card = await renderedCard(msg);
      assert.ok(card.classList.contains("ex2e-card--roll"));
      assert.equal(card.querySelector(".ex2e-card__title")?.textContent, "Q CCS roll");
      assert.ok(card.querySelector(".ex2e-card__banner"), "result banner present");
      assert.equal(card.querySelectorAll(".die-result").length, 4);
    });

    it("[CHAT-SHELL-02] cardFamily option changes the family", async () => {
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      const msg = await new ExaltedRoll({ pool: 2, cardFamily: "combat" }).toMessage({});
      const card = await renderedCard(msg);
      assert.ok(card.classList.contains("ex2e-card--combat"));
    });

    it("[CHAT-SHELL-03] charm activation card: charm family, image header, Reverse becomes done", async () => {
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

    it("[CHAT-SHELL-04] spell cast and DB flux templates render through the shell", async () => {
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

    it("[CHAT-SHELL-05] charm-activation-combined and item-card templates render through the shell", async () => {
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

    it("[CHAT-SHELL-06] attack card (real render path): outer wrapper keeps data-*, Roll Damage is a primary button", async () => {
      const { renderAttackCardContent } = await import("../../../module/rolls/exalted-roll.mjs");
      const attacker = await createTempCharacter({ name: "Q-CCS-Atk" });
      const target   = await createTempCharacter({ name: "Q-CCS-Tgt" });
      // Same snapshot shape as knockback-smoke: manual DV 0 → hit, ready to roll damage.
      const attack = {
        actorId: attacker.id, targetId: target.id, weaponId: null, abilityKey: "melee",
        successes: 7, defense: { type: "manual", dv: 0 },
        weaponDamage: 5, addStrength: false, damageType: "lethal",
        targetSoak: 0, targetHardness: 0,
      };
      const msg = await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor: attacker }),
        content: await renderAttackCardContent(attack),
        flags:   { exalted2e: { attack } },
      });
      const wrapper = await waitFor(() => document.querySelector(`[data-message-id="${msg.id}"] .ex2e-attack-card`));
      assert.equal(wrapper.dataset.damagePool, "12", "root data-* kept on the outer wrapper");
      const card = wrapper.querySelector(":scope > .ex2e-card");
      assert.ok(card?.classList.contains("ex2e-card--combat"), "combat family shell inside the wrapper");
      assert.ok(card.querySelector(".ex2e-card__banner--success"), "Hit banner");
      assert.ok(card.querySelector(".btn-roll-damage.ex2e-btn.ex2e-btn--primary"), "Roll Damage is primary");
      assert.equal(card.querySelector(".soak-input")?.textContent.trim(), "0", "soak number readable by the handler");
      assert.notOk(card.querySelector(".btn-roll"), "no old pill buttons");
    });

    it("[CHAT-SHELL-07] attack card pre-defense: two Defend buttons, Undodgeable struck through", async () => {
      const el = await renderToElement(ATTACK_TPL, {
        weaponName: "Q Sword", actorName: "A", pool: 6, successes: 3,
        dice: [{ face: 8, cls: "success" }, { face: 3, cls: "miss" }],
        targetId: "t1", targetName: "B",
        targetDodgeDV: 3, targetParryDV: 4, undodgeable: true, targetBaseDodgeDV: 3,
      });
      const btns = el.querySelectorAll(".btn-defend.ex2e-btn");
      assert.equal(btns.length, 2);
      assert.ok(el.querySelector('.btn-defend[data-defense-type="dodge"].is-nullified s'), "base Dodge DV struck through");
      assert.equal(el.querySelector(".ex2e-card__title")?.textContent, "Q Sword");
    });

    it("[CHAT-SHELL-08] attack card after damage: Apply Damage primary, knockback section kept", async () => {
      const el = await renderToElement(ATTACK_TPL, {
        weaponName: "Q Sword", actorName: "A", pool: 6, successes: 5, dice: [],
        defenseChosen: true, defenseLabelKey: "EX2E.DodgeDV", targetDV: 2,
        showResolution: true, hit: true, threshold: 3, showRollDamage: true,
        damageResult: { diceDetails: [{ face: 9, cls: "success" }], rawDamage: 1, effectivePool: 1,
                        damagePool: 4, soak: 3, damageTypeLabel: "L", damageType: "lethal",
                        targetId: "t1", showApplyBtn: true },
        knockback: { fired: true, distance: 2, tokenMoved: true, knockdownPending: true },
      });
      assert.ok(el.querySelector('.btn-apply-damage.ex2e-btn--primary[data-damage="1"]'));
      assert.ok(el.querySelector(".knockback-resolution .btn-knockdown-resist.ex2e-btn"));
      assert.equal(el.querySelectorAll(".ex2e-btn--primary").length, 1, "one primary per card");
    });

    it("[CHAT-SHELL-09] area attack: per-target rows carry their target id before and after the resist roll", async () => {
      const el = await renderToElement(ATTACK_TPL, {
        id: "m1", weaponName: "Q Blast", actorName: "A", pool: 4, dice: [], rawDamage: 3, damageType: "bashing",
        isAreaAttack: true, areaShape: "circle", regionId: "r1",
        areaTargets: [{ id: "a", name: "Alpha" }, { id: "b", name: "Beta" }, { id: "c", name: "Gamma" }],
        areaResistResults: { a: { passed: false, successes: 1 }, b: { passed: true, successes: 3 } },
        areaResist: { effect: "halve" },
      });
      assert.equal(el.querySelectorAll(".area-target-row").length, 3);
      const apply = el.querySelector('.area-target-row[data-target-id="a"] .btn-apply-area-damage.ex2e-btn');
      assert.equal(apply?.dataset.targetId, "a", "Apply Damage button carries its own target id");
      assert.equal(apply.dataset.rawDamage, "3");
      assert.equal(apply.dataset.resistEffect, "halve");
      assert.ok(el.querySelector('.area-target-row[data-target-id="b"] .area-resist-success'));
      // No resist result yet → Roll Resist button (regression: #with on undefined rendered nothing).
      const resist = el.querySelector('.area-target-row[data-target-id="c"] .btn-roll-area-resist.ex2e-btn');
      assert.equal(resist?.dataset.targetId, "c");
      assert.equal(resist.dataset.messageId, "m1");
      assert.ok(el.querySelector('.btn-remove-area-template.ex2e-btn[data-region-id="r1"]'));

      // Before any resist roll, areaResistResults is unset: every target gets Roll Resist.
      const fresh = await renderToElement(ATTACK_TPL, {
        id: "m2", weaponName: "Q Blast", actorName: "A", pool: 4, dice: [], rawDamage: 3,
        isAreaAttack: true, areaShape: "circle", regionId: "r1",
        areaTargets: [{ id: "a", name: "Alpha" }, { id: "b", name: "Beta" }],
      });
      assert.equal(fresh.querySelectorAll(".btn-roll-area-resist").length, 2);
    });

    it("[CHAT-SHELL-10] social attack card: social family, Step 2 then response then resolution", async () => {
      const base = {
        attackerName: "Sole", defenderName: "Mark", attackerImg: "icons/svg/mystery-man.svg",
        intentLabel: "Compel", pool: 6, rollSuccesses: 3, baseMDV: 2,
      };
      const pre = await renderToElement(SOCIAL_TPL, { ...base, preStep2EffectiveMDV: 2, canDefend: true });
      const card = pre.querySelector(".ex2e-card");
      assert.ok(card.classList.contains("ex2e-card--social"));
      assert.ok(card.classList.contains("social-attack-card"), "old hook class kept");
      assert.equal(card.querySelector(".ex2e-card__subtitle")?.textContent, "Sole → Mark");
      assert.ok(card.querySelector(".btn-social-step2.ex2e-btn--primary"));

      const hit = await renderToElement(SOCIAL_TPL, {
        ...base, step2Resolved: true, effectiveMDV: 2, netSuccesses: 1, hit: true,
        wpToResist: 2, canRespond: true, canAffordResist: true,
      });
      assert.ok(hit.querySelector(".ex2e-card__banner--success"));
      assert.ok(hit.querySelector('.btn-social-resist.ex2e-btn[data-wp="2"]'));
      assert.ok(hit.querySelector(".btn-social-accept.ex2e-btn"));

      const done = await renderToElement(SOCIAL_TPL, {
        ...base, step2Resolved: true, hit: true, wpToResist: 2,
        resolution: { outcome: "resisted", wpSpentByDefender: 2 }, canReverse: true,
      });
      assert.ok(done.querySelector(".ex2e-card__banner--info"), "resolution banner");
      assert.ok(done.querySelector(".btn-social-reverse.ex2e-btn--danger"));
      assert.notOk(done.querySelector(".btn-social-accept"), "no response buttons after resolution");
    });

    it("[CHAT-SHELL-11] area attack: Roll Resist works on a fresh card and on the second target", async () => {
      // Regression: the handler bound only the first button (querySelector) and the
      // fresh card has an empty data-message-id, so every click returned early.
      const attacker = await createTempCharacter({ name: "Q-CCS-AreaAtk" });
      const alpha    = await createTempCharacter({ name: "Q-CCS-Alpha" });
      const beta     = await createTempCharacter({ name: "Q-CCS-Beta" });
      // Same shape as the area-attack snapshot in rollAttack (rolls/exalted-roll.mjs).
      const areaAttack = {
        actorId: attacker.id, actorName: attacker.name, weaponName: "Q Blast",
        dice: [], pool: 4, rawDamage: 3, damageType: "bashing", moteCost: 0,
        isAreaAttack: true, regionId: "none", areaShape: "circle",
        areaTargets: [{ id: alpha.id, name: alpha.name }, { id: beta.id, name: beta.name }],
        areaResist: { pool: "stamina+resistance", difficulty: 1, effect: "halve" },
        attackCharms: [],
      };
      const msg = await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor: attacker }),
        content: await foundry.applications.handlebars.renderTemplate(ATTACK_TPL, areaAttack),
        flags:   { exalted2e: { attack: areaAttack } },
      });
      const sel = id => `[data-message-id="${msg.id}"] .area-target-row[data-target-id="${id}"] .btn-roll-area-resist`;
      const betaBtn = await waitFor(() => document.querySelector(sel(beta.id)));
      assert.equal(betaBtn.dataset.messageId, "", "fresh card has no message id yet");
      betaBtn.click();

      const results = await waitFor(() => game.messages.get(msg.id)?.flags?.exalted2e?.attack?.areaResistResults);
      assert.ok(results[beta.id], "second target's resist result stored");
      assert.notOk(results[alpha.id], "first target untouched");
      // The re-rendered card stamps the message id on the remaining button.
      const alphaBtn = await waitFor(() => {
        const b = document.querySelector(sel(alpha.id));
        return b?.dataset.messageId === msg.id ? b : null;
      });
      assert.ok(alphaBtn);
    });

    it("[CHAT-SHELL-12] social attack card after Reverse: Reversed banner shows while Step 2 is pending again", async () => {
      // Reverse clears resolution + step2Resolved but keeps reversed: true (hooks/chat-cards.mjs).
      const el = await renderToElement(SOCIAL_TPL, {
        attackerName: "Sole", defenderName: "Mark", attackerImg: "icons/svg/mystery-man.svg",
        intentLabel: "Compel", pool: 6, rollSuccesses: 3, baseMDV: 2, preStep2EffectiveMDV: 2,
        reversed: true, step2Resolved: false, resolution: null, canDefend: true,
      });
      const banner = el.querySelector(".ex2e-card__banner--failure");
      assert.ok(banner, "Reversed banner rendered");
      assert.include(banner.textContent, game.i18n.localize("EX2E.SocialAttackReversed"));
      assert.ok(el.querySelector(".btn-social-step2"), "Step 2 can be resolved again");
    });
  });
}
