// tests/quench/chat-cards/click-damage.mjs
// Real clicks on Roll Damage, Apply Damage and the area-attack buttons of the attack card.
// Damage dice are pinned with stubRollFaces (every die shows 7 = 1 success), so the damage
// pool the handler computes is also the raw damage dealt.
import { sweep, cleanupOnAfter, register } from "../_helpers/cleanup.mjs";
import { assertTestWorld } from "../_helpers/world.mjs";
import { createTempCharacter } from "../_helpers/actors.mjs";
import { createTempCharm } from "../_helpers/charms.mjs";
import { waitFor, deleteNewMessages } from "../_helpers/wait.mjs";
import {
  cardButton, renderCard, captureNotify, denyOwnership, stubRollFaces, stubExaltedFaces,
  overrideSettings, waitForFlag
} from "../_helpers/card-click.mjs";
import { renderAttackCardContent } from "../../../module/rolls/exalted-roll.mjs";

/** Tough target: high Stamina and Resistance keep the knockback chain from firing. */
async function makeTarget(name) {
  const t = await createTempCharacter({ name, sta: 5, res: 5 });
  await t.update({
    "system.essence.value": 5,
    "system.motes.peripheral.value": 30, "system.motes.peripheral.max": 30,
    "system.motes.personal.value": 10, "system.motes.personal.max": 10
  });
  return t;
}
const motes = a => (a.system.motes.peripheral.value ?? 0) + (a.system.motes.personal.value ?? 0);
const lethal = a => a.system.health.lethal ?? 0;

/**
 * Post an attack card that is ready for Roll Damage: manual DV 0, 3 successes, weapon damage 2,
 * so the raw damage pool is 5. `extra` overrides or adds snapshot fields.
 */
async function postDamageCard(attacker, target, extra = {}) {
  const attack = {
    actorId: attacker.id, actorName: attacker.name,
    targetId: target?.id ?? null, targetName: target?.name ?? "",
    weaponId: null, weaponName: "Q Blade", abilityKey: "melee",
    pool: 6, dice: [{ face: 9, succs: 1, cls: "success" }], successes: 3,
    defense: { type: "manual", dv: 0 },
    weaponDamage: 2, addStrength: false, damageType: "lethal",
    targetSoak: 1, targetHardness: 0,
    ...extra
  };
  return ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor: attacker }),
    content: await renderAttackCardContent(attack),
    flags: { exalted2e: { attack } }
  });
}
const atk = m => game.messages.get(m.id).flags.exalted2e.attack;
const SETTLE = () => new Promise(r => setTimeout(r, 300));

export function registerClickDamage(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Attack card damage and area click handlers", function () {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    // Fails if: Roll Damage stops reading the card dataset (pool, soak), stops storing damageResult in the flags, or Apply Damage stops applying exactly the rolled damage and hiding itself.
    it("[CHAT-CLICKDAMAGE-01] Roll Damage then Apply Damage (manual apply) deals the rolled damage once", async () => {
      const before = new Set(game.messages.map(m => m.id));
      overrideSettings({ autoApplyDamage: false });
      stubRollFaces(7);
      const attacker = await createTempCharacter({ name: "Q-CD01-Atk" });
      const target   = await makeTarget("Q-CD01-Tgt");
      const lethalBefore = lethal(target);
      try {
        const msg = await postDamageCard(attacker, target);
        const [, btn] = await cardButton(msg, ".btn-roll-damage");
        assert.ok(btn, "Roll Damage button shown");
        btn.click();
        await waitForFlag(msg, "attack.damageResult");
        const r = atk(msg).damageResult;
        assert.equal(r.damagePool, 5);
        assert.equal(r.soak, 1, "soak read from the card");
        assert.equal(r.effectivePool, 4, "5 - 1 soak");
        assert.equal(r.rawDamage, 4, "four dice at 7 = four successes");
        assert.equal(r.damageTypeLabel, "L");
        assert.isTrue(r.showApplyBtn, "manual apply mode offers Apply Damage");
        assert.equal(lethal(target), lethalBefore, "nothing applied yet");

        const el = await renderCard(msg);
        const apply = el.querySelector(".btn-apply-damage");
        assert.ok(apply, "Apply Damage shown");
        assert.equal(apply.dataset.damage, "4");
        assert.notOk(el.querySelector(".btn-roll-damage"), "Roll Damage replaced by the result");
        apply.click();
        await waitFor(() => lethal(target) === lethalBefore + 4);
        await waitForFlag(msg, "attack.damageResult");
        await waitFor(() => atk(msg).damageResult.showApplyBtn === false);
        await waitFor(async () => !(await renderCard(msg)).querySelector(".btn-apply-damage"));
        assert.notOk((await renderCard(msg)).querySelector(".btn-apply-damage"), "Apply button hidden after use");
        assert.equal(atk(msg).damageResult.rawDamage, 4, "damageResult kept for later re-renders");
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: auto-apply stops applying damage straight from Roll Damage, stops adding the damage-driven penalty effect, or stops prompting the attacker's movement.
    it("[CHAT-CLICKDAMAGE-02] Roll Damage with auto-apply applies damage, the damage-driven penalty and the movement prompt", async () => {
      const before = new Set(game.messages.map(m => m.id));
      overrideSettings({ autoApplyDamage: true });
      stubRollFaces(7);
      const infos = captureNotify("info");
      const attacker = await createTempCharacter({ name: "Q-CD02-Atk" });
      const target   = await makeTarget("Q-CD02-Tgt");
      const lethalBefore = lethal(target);
      try {
        const msg = await postDamageCard(attacker, target, {
          attackerMovement: { enabled: true },
          damageDrivenPenalty: { perHL: 1, scope: "physicalAttributes" }
        });
        const [, btn] = await cardButton(msg, ".btn-roll-damage");
        btn.click();
        await waitFor(() => lethal(target) === lethalBefore + 4);
        const r = atk(msg).damageResult;
        assert.equal(r.rawDamage, 4);
        assert.isFalse(r.showApplyBtn, "no Apply button in auto mode");
        const name = game.i18n.localize("EX2E.DamageDrivenPenalty");
        await waitFor(() => target.effects.find(e => e.name === name));
        const ae = target.effects.find(e => e.name === name);
        assert.deepEqual(ae.flags.exalted2e.internalPenalty, { type: "physical", value: 4 });
        await waitFor(() => infos.includes(game.i18n.localize("EX2E.AttackerMovementPrompt")));
        await waitFor(async () => !(await renderCard(msg)).querySelector(".btn-apply-damage"));
        assert.notOk((await renderCard(msg)).querySelector(".btn-apply-damage"));
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: any card modifier (ignore soak, post-soak dice, minimum damage, overwhelming, raw bonus, post-soak multiplier, success multiplier) stops reaching the damage pool.
    it("[CHAT-CLICKDAMAGE-03] each damage modifier on the card changes the rolled pool as documented", async () => {
      overrideSettings({ autoApplyDamage: false });
      stubRollFaces(7);
      const attacker = await createTempCharacter({ name: "Q-CD03-Atk" });
      const target   = await makeTarget("Q-CD03-Tgt");
      // pool is 5 (3 threshold + 2 weapon) in every case
      const cases = [
        { label: "plain, soak 1",              extra: { targetSoak: 1 },                                  pool: 4, raw: 4 },
        { label: "ignore soak",                extra: { targetSoak: 3, ignoreSoak: true },                pool: 5, raw: 5 },
        { label: "post-soak dice past soak",   extra: { targetSoak: 50, postSoakDamageDice: 2 },          pool: 2, raw: 2 },
        { label: "minimum damage floor",       extra: { targetSoak: 50, minimumDamage: 3 },               pool: 3, raw: 3 },
        { label: "overwhelming floor",         extra: { targetSoak: 50, overwhelming: 2 },                pool: 2, raw: 2 },
        { label: "raw damage bonus dice",      extra: { targetSoak: 1, rawDamageBonus: 2 },               pool: 6, raw: 6 },
        { label: "post-soak multiplier x2",    extra: { targetSoak: 1, postSoakDamageMultiplier: 2 },     pool: 8, raw: 8 },
        { label: "damage success multiplier",  extra: { targetSoak: 1, damageSuccessMultiplier: 2 },      pool: 4, raw: 8 }
      ];
      const before = new Set(game.messages.map(m => m.id));
      try {
        for (const c of cases) {
          const msg = await postDamageCard(attacker, target, c.extra);
          const [, btn] = await cardButton(msg, ".btn-roll-damage");
          btn.click();
          await waitForFlag(msg, "attack.damageResult");
          const r = atk(msg).damageResult;
          assert.equal(r.effectivePool, c.pool, `${c.label}: effective pool`);
          assert.equal(r.rawDamage, c.raw, `${c.label}: raw damage`);
        }
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: the Spirit-Cutting upgrade stops applying to spirit targets only, or the damage label stops following the upgraded type.
    it("[CHAT-CLICKDAMAGE-04] spiritAggravatedDamage upgrades damage against a spirit NPC only", async () => {
      const before = new Set(game.messages.map(m => m.id));
      overrideSettings({ autoApplyDamage: false });
      stubRollFaces(7);
      const attacker = await createTempCharacter({ name: "Q-CD04-Atk" });
      const mortal   = await makeTarget("Q-CD04-Mortal");
      const spirit   = register(await Actor.create({ name: "Q-CD04-Spirit", type: "npc", system: { npcType: "spirit" } }));
      try {
        const onSpirit = await postDamageCard(attacker, spirit, { spiritAggravatedDamage: true });
        (await renderCard(onSpirit)).querySelector(".btn-roll-damage").click();
        await waitForFlag(onSpirit, "attack.damageResult");
        assert.equal(atk(onSpirit).damageResult.damageType, "aggravated");
        assert.equal(atk(onSpirit).damageResult.damageTypeLabel, "A");

        const onMortal = await postDamageCard(attacker, mortal, { spiritAggravatedDamage: true });
        (await renderCard(onMortal)).querySelector(".btn-roll-damage").click();
        await waitForFlag(onMortal, "attack.damageResult");
        assert.equal(atk(onMortal).damageResult.damageType, "lethal", "a mortal is not upgraded");
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: defender passive charms stop reducing the pool (post-soak reduction) or an attacker's Creature of Darkness effect stops triggering the defender's raw-damage reduction.
    it("[CHAT-CLICKDAMAGE-05] defender passive reductions lower the damage pool", async () => {
      const before = new Set(game.messages.map(m => m.id));
      overrideSettings({ autoApplyDamage: false });
      stubRollFaces(7);
      const attacker = await createTempCharacter({ name: "Q-CD05-Atk" });
      const target   = await makeTarget("Q-CD05-Tgt");
      await createTempCharm(target, { name: "Q Hide", duration: "permanent", postSoakDamageReduction: 2 });
      try {
        const msg = await postDamageCard(attacker, target);
        (await renderCard(msg)).querySelector(".btn-roll-damage").click();
        await waitForFlag(msg, "attack.damageResult");
        assert.equal(atk(msg).damageResult.effectivePool, 2, "(5 - 1 soak) - 2 post-soak reduction");

        await createTempCharm(target, { name: "Q Dark Ward", duration: "permanent", creatureOfDarknessRawDamageReduction: "2" });
        await attacker.createEmbeddedDocuments("ActiveEffect", [{
          name: "Q Creature of Darkness", disabled: false, flags: { exalted2e: { creatureOfDarkness: true } }
        }]);
        const msg2 = await postDamageCard(attacker, target);
        (await renderCard(msg2)).querySelector(".btn-roll-damage").click();
        await waitForFlag(msg2, "attack.damageResult");
        assert.equal(atk(msg2).damageResult.effectivePool, 0, "((5 - 2 CoD) - 1 soak) - 2 post-soak, floored at 0");
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: the per-mote post-soak reduction stops prompting, stops spending exactly the chosen motes, or stops applying the reduction.
    it("[CHAT-CLICKDAMAGE-06] per-mote damage reduction spends the chosen motes and lowers the pool", async () => {
      const before = new Set(game.messages.map(m => m.id));
      overrideSettings({ autoApplyDamage: false });
      stubRollFaces(7);
      const DialogV2 = foundry.applications.api.DialogV2;
      const origWait = DialogV2.wait;
      let prompts = 0;
      DialogV2.wait = async () => { prompts++; return 2; };
      cleanupOnAfter(() => { DialogV2.wait = origWait; });
      const attacker = await createTempCharacter({ name: "Q-CD06-Atk" });
      const target   = await makeTarget("Q-CD06-Tgt");
      await createTempCharm(target, { name: "Q Mote Ward", duration: "permanent", postSoakDamageReductionPerMote: 1 });
      const motesBefore = motes(target);
      try {
        const msg = await postDamageCard(attacker, target);
        (await renderCard(msg)).querySelector(".btn-roll-damage").click();
        await waitForFlag(msg, "attack.damageResult");
        assert.equal(prompts, 1, "the defender was prompted once");
        assert.equal(atk(msg).damageResult.effectivePool, 2, "(5 - 1 soak) - 2 motes x 1");
        await waitFor(() => motesBefore - motes(target) === 2);
      } finally {
        await deleteNewMessages(before);
      }
    });

    /** Message carrying an area attack plus injected area buttons (the handlers only need the buttons and flags). */
    async function postAreaCard(attacker, buttonsHtml, areaResist = { pool: "stamina+resistance", difficulty: 3 }, extraAttack = {}) {
      const attack = {
        actorId: attacker.id, actorName: attacker.name, weaponName: "Q Blast", pool: 5, dice: [], successes: 0,
        isAreaAttack: true, areaResist, weaponDamage: 5, damageType: "lethal", ...extraAttack
      };
      const base = await renderAttackCardContent(attack);
      return ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor: attacker }),
        content: `${base}<div class="q-area-buttons">${buttonsHtml}</div>`,
        flags: { exalted2e: { attack } }
      });
    }

    // Fails if: the area resist button stops storing { successes, passed } per target, stops comparing against the difficulty, or stops posting the result card.
    it("[CHAT-CLICKDAMAGE-07] area resist roll stores the result per target and posts a result card", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const attacker = await createTempCharacter({ name: "Q-CD07-Atk" });
      const winner = await makeTarget("Q-CD07-Winner");
      const loser  = await makeTarget("Q-CD07-Loser");
      try {
        const msg = await postAreaCard(attacker,
          `<button class="btn-roll-area-resist" data-target-id="${winner.id}"></button>`
        + `<button class="btn-roll-area-resist" data-target-id="${loser.id}"></button>`);
        const el = await renderCard(msg);
        const [bWin, bLose] = el.querySelectorAll(".btn-roll-area-resist");

        await stubExaltedFaces([10, 10]);          // 4 successes vs difficulty 3
        bWin.click();
        await waitFor(() => atk(msg).areaResistResults?.[winner.id]);
        assert.deepEqual(atk(msg).areaResistResults[winner.id], { successes: 4, passed: true });
        assert.ok(game.messages.some(m => !before.has(m.id) && m.id !== msg.id && m.content.includes("Q-CD07-Winner")),
          "result card posted for the winner");

        const { ExaltedRoll, ExaltedRollResult } = await import("../../../module/rolls/exalted-roll.mjs");
        ExaltedRoll.prototype.evaluate = async function () {
          return new ExaltedRollResult([2, 3], { pool: 2, foundryRoll: await new Roll("1d1").evaluate() });
        };
        bLose.click();
        await waitFor(() => atk(msg).areaResistResults?.[loser.id]);
        assert.deepEqual(atk(msg).areaResistResults[loser.id], { successes: 0, passed: false });
        assert.deepEqual(atk(msg).areaResistResults[winner.id], { successes: 4, passed: true }, "first result kept");
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: the area resist button rolls for a user who does not own the target.
    it("[CHAT-CLICKDAMAGE-08] area resist by a user who does not own the target warns and stores nothing", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const attacker = await createTempCharacter({ name: "Q-CD08-Atk" });
      const target   = await makeTarget("Q-CD08-Tgt");
      const warns = captureNotify("warn");
      try {
        const msg = await postAreaCard(attacker, `<button class="btn-roll-area-resist" data-target-id="${target.id}"></button>`);
        denyOwnership(target);
        (await renderCard(msg)).querySelector(".btn-roll-area-resist").click();
        await waitFor(() => warns.length === 1);
        assert.equal(warns[0], game.i18n.localize("EX2E.DefenseNotAllowed"));
        assert.notOk(atk(msg).areaResistResults);
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: Apply Area Damage stops honouring the resist effect (avoid keeps full damage, reduce subtracts successes, floor at 0) or stops checking ownership.
    it("[CHAT-CLICKDAMAGE-09] Apply Area Damage: avoid keeps the damage, reduce subtracts successes, a full reduction deals none", async () => {
      const before = new Set(game.messages.map(m => m.id));
      const attacker = await createTempCharacter({ name: "Q-CD09-Atk" });
      const target   = await makeTarget("Q-CD09-Tgt");
      const btn = (raw, succ, effect) =>
        `<button class="btn-apply-area-damage" data-target-id="${target.id}" data-raw-damage="${raw}" data-resist-successes="${succ}" data-damage-type="lethal" data-resist-effect="${effect}"></button>`;
      const base = lethal(target);
      try {
        const msg = await postAreaCard(attacker, btn(2, 9, "avoid") + btn(4, 2, "reduce") + btn(2, 5, "reduce"));
        const [avoid, reduce, wipe] = (await renderCard(msg)).querySelectorAll(".btn-apply-area-damage");
        // querySelectorAll listeners: the hook binds every .btn-apply-area-damage in this render
        avoid.click();
        await waitFor(() => lethal(target) === base + 2);
        reduce.click();
        await waitFor(() => lethal(target) === base + 4);
        wipe.click();
        await SETTLE();
        assert.equal(lethal(target), base + 4, "a reduction past the damage deals nothing");

        const warns = captureNotify("warn");
        denyOwnership(target);
        avoid.click();
        await waitFor(() => warns.length === 1);
        assert.equal(lethal(target), base + 4, "non-owner applies nothing");
      } finally {
        await deleteNewMessages(before);
      }
    });

    // Fails if: Remove Area Template stops deleting the region it names.
    it("[CHAT-CLICKDAMAGE-10] Remove Area Template deletes the region on the scene", async function () {
      const scene = canvas?.scene;
      if (!scene || !game.user.isGM) return this.skip();
      const before = new Set(game.messages.map(m => m.id));
      const attacker = await createTempCharacter({ name: "Q-CD10-Attacker" });
      const [region] = await scene.createEmbeddedDocuments("Region", [{
        name: "Q-CD10-Area", shapes: [{ type: "rectangle", x: 0, y: 0, width: 100, height: 100 }]
      }]);
      register(region);
      const warns = captureNotify("warn");
      const errors = captureNotify("error");
      try {
        const msg = await postAreaCard(attacker, "", undefined, { regionId: region.id });
        // The real attack card renders the Remove button from attack.regionId; the hook binds the first one.
        const button = (await renderCard(msg)).querySelector(".btn-remove-area-template");
        assert.ok(button, "the card renders the Remove Area Template button");
        assert.equal(button.dataset.regionId, region.id, "the button keeps the region id");
        button.click();
        try {
          await waitFor(() => !scene.regions.has(region.id) || warns.length || errors.length);
        } catch (err) {
          assert.fail(`region still on the scene after the click (canvas.scene is the test scene: ${canvas.scene?.id === scene.id}, warnings: ${JSON.stringify(warns)}, errors: ${JSON.stringify(errors)})`);
        }
        assert.deepEqual(warns, [], "no warning was shown");
        assert.deepEqual(errors, [], "no error was shown");
        assert.isFalse(scene.regions.has(region.id));
      } finally {
        await deleteNewMessages(before);
      }
    });
  });
}
