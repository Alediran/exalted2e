import { assertTestWorld }       from "../_helpers/world.mjs";
import { sweep, register, cleanupOnAfter } from "../_helpers/cleanup.mjs";
import { createTempCharacter }   from "../_helpers/actors.mjs";
import { createTempCharm }       from "../_helpers/charms.mjs";
import { createTempItem }        from "../_helpers/items.mjs";
import { chatMessageByFlag }     from "../_helpers/messages.mjs";
import { placeToken }            from "../_helpers/scenes.mjs";
import { stubDialog, stubCooperativeCharmDialog } from "../_helpers/dialogs.mjs";
import { deleteNewMessages, waitFor } from "../_helpers/wait.mjs";
import { getOutOfAspectSurcharge, getForeignCharmSurcharge, getCelestialMASurcharge } from "../../../module/helpers/aspect-surcharge.mjs";
import { stubNotify, stubDialogV2, stubCircleFolder, createCircleFolder } from "../_helpers/stubs.mjs";

/** Actor with generous pools; essence 5 keeps the derived mote maximum above 20/10. */
async function setupActor(name, extra = {}) {
  const actor = await createTempCharacter({ name });
  await actor.update({
    "system.essence.value":          5,
    "system.motes.peripheral.value": 20,
    "system.motes.peripheral.max":   20,
    "system.motes.personal.value":   10,
    "system.motes.personal.max":     10,
    "system.willpower.value":        5,
    "system.willpower.max":          5,
    "system.experience.value":       30,
    "system.experience.total":       30,
    ...extra
  });
  return actor;
}

function charmFor(actor, extra = {}) {
  return createTempCharm(actor, {
    name: "Effect Test Charm", charmType: "simple", duration: "instant",
    cost: { formula: "—" }, ...extra
  });
}

function ledgerOf(charm) {
  const card = chatMessageByFlag("charmActivation", v => v?.charmId === charm.id);
  return card?.flags?.exalted2e?.charmActivation?.ledger ?? null;
}

/** Temporarily set EX2E.foiTypes[type] = list (Flaw of Invulnerability options). */
function withFoiTypes(type, list) {
  const foi = game.exalted2e.EX2E.foiTypes;
  const had = Object.hasOwn(foi, type);
  const prev = foi[type];
  foi[type] = list;
  cleanupOnAfter(() => { if (had) foi[type] = prev; else delete foi[type]; });
}

export function registerCharmActivationEffects(context) {
  const { describe, it, before, afterEach, assert } = context;

  let messageIds;
  const hooks = () => {
    before(() => { assertTestWorld(); messageIds = new Set(game.messages.map(m => m.id)); });
    afterEach(async () => { await sweep(); await deleteNewMessages(messageIds); });
  };

  // ── Overdrive and surcharge costs ───────────────────────────────────────

  describe("charm activation: overdrive and surcharge costs", function () {
    hooks();

    // Fails if: activateCharm stops evaluating charm.overdriveMotes and calling actor.addOverdriveMotes after spending.
    it("[CHARM-EFFECT-01] overdriveMotes grants the evaluated amount to the Overdrive pool on activation", async function () {
      const actor = await setupActor("Effect Overdrive Actor", { "system.exaltType": "alchemical" });
      const charm = await charmFor(actor, { overdriveMotes: "2" });
      assert.equal(actor.system.motes.peripheral.overdrive ?? 0, 0, "precondition: empty Overdrive pool");

      assert.equal(await charm.activateCharm({ skipXpConfirm: true }), true);

      assert.equal(actor.system.motes.peripheral.overdrive, 2, "Overdrive pool gained 2");
    });

    // Fails if: a single surcharge option stops asking for confirmation, or a confirmed surcharge is not added to the mote spend.
    it("[CHARM-EFFECT-02] a single surcharge option is confirmed and its motes are spent", async function () {
      const actor = await setupActor("Effect Surcharge Yes Actor");
      const charm = await charmFor(actor, { cost: { formula: "—(2m)" } });
      const { calls } = stubDialogV2("confirm", [true]);

      assert.equal(await charm.activateCharm({ skipXpConfirm: true }), true);

      assert.equal(calls.length, 1, "confirm dialog opened once");
      assert.equal(actor.system.motes.peripheral.value, 18, "2m surcharge spent");
      assert.equal(ledgerOf(charm).moteBreakdown.fromPrimary, 2, "ledger records the 2 motes");
    });

    // Fails if: declining the surcharge still charges it, or the decline cancels the whole activation.
    it("[CHARM-EFFECT-03] declining a single surcharge option activates the charm without paying it", async function () {
      const actor = await setupActor("Effect Surcharge No Actor");
      const charm = await charmFor(actor, { cost: { formula: "—(2m)" } });
      stubDialogV2("confirm", [false]);

      assert.equal(await charm.activateCharm({ skipXpConfirm: true }), true);

      assert.equal(actor.system.motes.peripheral.value, 20, "nothing spent");
      assert.isNull(ledgerOf(charm).moteBreakdown, "ledger shows no mote spend");
    });

    // Fails if: surcharge options with willpower/health/XP stop being spent after the mote cost, or stop being recorded in the ledger.
    it("[CHARM-EFFECT-04] a confirmed surcharge spends its willpower, health and XP and records each in the ledger", async function () {
      const actor = await setupActor("Effect Surcharge Extras Actor");
      const charm = await charmFor(actor, { cost: { formula: "—(1wp, 1bhl, 1lhl, 1ahl, 1xp)" } });
      const lethalBefore = actor.system.health?.lethal ?? 0;
      stubDialogV2("confirm", [true]);

      assert.equal(await charm.activateCharm({ skipXpConfirm: true }), true);

      assert.equal(actor.system.willpower.value, 4, "1 willpower spent");
      assert.equal(actor.system.experience.value, 29, "1 XP spent");
      assert.equal((actor.system.health?.lethal ?? 0) - lethalBefore, 1, "1 lethal box added");
      const ledger = ledgerOf(charm);
      assert.equal(ledger.willpower, 1);
      assert.equal(ledger.bashing, 1);
      assert.equal(ledger.lethal, 1);
      assert.equal(ledger.aggravated, 1);
      assert.equal(ledger.xp, 1);
    });

    // Fails if: the multi-option surcharge picker stops mapping the chosen index to that option's motes.
    it("[CHARM-EFFECT-05] several surcharge options open a picker and the chosen option is paid", async function () {
      const actor = await setupActor("Effect Surcharge Pick Actor");
      const charm = await charmFor(actor, { cost: { formula: "—(2m or 4m)" } });
      const { calls } = stubDialogV2("wait", [1]); // pick the second option

      assert.equal(await charm.activateCharm({ skipXpConfirm: true }), true);

      assert.equal(calls.length, 1, "picker opened once");
      assert.include(calls[0].content, "2m", "first option offered");
      assert.include(calls[0].content, "4m", "second option offered");
      assert.equal(actor.system.motes.peripheral.value, 16, "4m spent (option index 1)");
    });

    // Fails if: choosing Skip in the surcharge picker still charges an option.
    it("[CHARM-EFFECT-06] skipping the multi-option surcharge picker pays nothing", async function () {
      const actor = await setupActor("Effect Surcharge Skip Actor");
      const charm = await charmFor(actor, { cost: { formula: "—(2m or 4m)" } });
      stubDialogV2("wait", ["skip"]);

      assert.equal(await charm.activateCharm({ skipXpConfirm: true }), true);

      assert.equal(actor.system.motes.peripheral.value, 20, "nothing spent");
    });
  });

  // ── Gossamer ────────────────────────────────────────────────────────────

  describe("charm activation: gossamer costs", function () {
    hooks();

    // Fails if: _spendActivationCosts stops deducting the parsed fixed gossamer cost or stops writing ledger.gossamer.
    it("[CHARM-EFFECT-07] a fixed gossamer cost is spent and recorded in the ledger", async function () {
      const actor = await setupActor("Effect Gossamer Actor", { "system.gossamer.value": 5, "system.gossamer.max": 5 });
      const charm = await charmFor(actor, { cost: { formula: "2g" } });

      assert.equal(await charm.activateCharm({ skipXpConfirm: true }), true);

      assert.equal(actor.system.gossamer.value, 3, "5 - 2 gossamer");
      assert.equal(ledgerOf(charm).gossamer, 2);
    });

    // Fails if: the Xg picker result is not used as the gossamer cost.
    it("[CHARM-EFFECT-08] a variable Xg cost spends the amount picked in the dialog", async function () {
      const actor = await setupActor("Effect Gossamer Var Actor", { "system.gossamer.value": 5, "system.gossamer.max": 5 });
      const charm = await charmFor(actor, { cost: { formula: "Xg" } });
      const { calls } = stubDialogV2("wait", [3]);

      assert.equal(await charm.activateCharm({ skipXpConfirm: true }), true);

      assert.equal(calls.length, 1, "gossamer picker opened once");
      assert.equal(actor.system.gossamer.value, 2, "5 - 3 gossamer");
      assert.equal(ledgerOf(charm).gossamer, 3);
    });

    // Fails if: cancelling the Xg picker still activates the charm or spends gossamer.
    it("[CHARM-EFFECT-09] cancelling the Xg picker aborts activation with nothing spent", async function () {
      const actor = await setupActor("Effect Gossamer Cancel Actor", { "system.gossamer.value": 5, "system.gossamer.max": 5 });
      const charm = await charmFor(actor, { cost: { formula: "Xg" } });
      stubDialogV2("wait", ["cancel"]);

      assert.equal(await charm.activateCharm({ skipXpConfirm: true }), false);

      assert.equal(actor.system.gossamer.value, 5, "gossamer untouched");
      assert.isNull(chatMessageByFlag("charmActivation", v => v?.charmId === charm.id), "no card");
    });
  });

  // ── Circle ally transfers ───────────────────────────────────────────────

  describe("charm activation: Circle ally effects", function () {
    hooks();

    async function circleWithAlly(name = "Effect Ally") {
      const folder = await createCircleFolder("Quench Circle " + name);
      const ally = await setupActor(name);
      await ally.update({ folder: folder.id });
      return { folder, ally };
    }

    // Fails if: moteLoan stops giving the picked ally the formula's motes, or ignores maxReceive.
    it("[CHARM-EFFECT-10] moteLoan gives the chosen Circle ally motes, capped by maxReceive", async function () {
      const actor = await setupActor("Effect Loan Actor");
      const { ally } = await circleWithAlly("Effect Loan Ally");
      await ally.update({ "system.motes.peripheral.value": 0 });
      const charm = await charmFor(actor, { moteLoan: { enabled: true, formula: "5", maxReceive: 2 } });
      const infos = stubNotify("info");
      stubDialogV2("prompt", [ally.id]);

      assert.equal(await charm.activateCharm({ skipXpConfirm: true }), true);

      assert.equal(ally.system.motes.peripheral.value, 2, "5 loaned, capped to maxReceive 2");
      assert.isTrue(
        infos.some(c => c[0] === game.i18n.format("EX2E.MoteLoanSuccess", { amount: 2, name: ally.name })),
        "success notice names the amount and ally"
      );
    });

    // Fails if: willpowerGift stops giving the picked ally willpower, or ignores maxTarget.
    it("[CHARM-EFFECT-11] willpowerGift gives the chosen Circle ally willpower, capped by maxTarget", async function () {
      const actor = await setupActor("Effect Gift Actor");
      const { ally } = await circleWithAlly("Effect Gift Ally");
      await ally.update({ "system.willpower.value": 1 });
      const before = ally.system.willpower.value;
      const cap = ally.system.willpower.dotRating ?? 5;
      if (before + 1 > cap) return this.skip();
      const charm = await charmFor(actor, { willpowerGift: { enabled: true, formula: "4", maxTarget: 1 } });
      stubDialogV2("prompt", [ally.id]);

      assert.equal(await charm.activateCharm({ skipXpConfirm: true }), true);

      assert.equal(ally.system.willpower.value, before + 1, "4 offered, capped to maxTarget 1");
    });

    // Fails if: a loan charm with no Circle allies stops warning, or blocks the activation.
    it("[CHARM-EFFECT-12] with no Circle allies the loan warns and the charm still activates", async function () {
      const actor = await setupActor("Effect NoAlly Actor");
      stubCircleFolder(null);
      const charm = await charmFor(actor, { moteLoan: { enabled: true, formula: "3", maxReceive: 0 } });
      const warns = stubNotify("warn");

      assert.equal(await charm.activateCharm({ skipXpConfirm: true }), true);

      assert.isTrue(warns.some(c => c[0] === game.i18n.localize("EX2E.NoCircleAlliesFound")), "no-allies warning");
    });

    // Fails if: capturesMalados stops creating the malados item with the entered name and essence rating, or creates one on cancel.
    it("[CHARM-EFFECT-13] capturesMalados creates a malados item from the dialog, and nothing on cancel", async function () {
      const actor = await setupActor("Effect Capture Actor");
      const charm = await charmFor(actor, { capturesMalados: true });
      const { queue } = stubDialogV2("prompt", [{ spiritName: "Quench Spirit", essenceRating: 3 }, null]);

      assert.equal(await charm.activateCharm({ skipXpConfirm: true }), true);
      const malados = actor.items.find(i => i.type === "malados");
      assert.ok(malados, "malados item created");
      assert.equal(malados.name, "Quench Spirit");
      assert.equal(malados.system.essenceRating, 3);

      assert.equal(await charm.activateCharm({ skipXpConfirm: true }), true);
      assert.equal(actor.items.filter(i => i.type === "malados").length, 1, "cancel adds no second item");
      assert.equal(queue.length, 0, "both prompts consumed");
    });

    // Fails if: transfersMalados stops warning when the actor holds no malados.
    it("[CHARM-EFFECT-14] transfersMalados without a held malados warns and activates", async function () {
      const actor = await setupActor("Effect NoMalados Actor");
      const charm = await charmFor(actor, { transfersMalados: true });
      const warns = stubNotify("warn");

      assert.equal(await charm.activateCharm({ skipXpConfirm: true }), true);

      assert.isTrue(warns.some(c => c[0] === game.i18n.localize("EX2E.NoMaladosFound")), "no-malados warning");
    });

    // Fails if: transfersMalados stops moving the malados (create on the ally, delete on the caster) with its system data.
    it("[CHARM-EFFECT-15] transfersMalados moves the chosen malados to the chosen ally", async function () {
      const actor = await setupActor("Effect Transfer Actor");
      const { ally } = await circleWithAlly("Effect Transfer Ally");
      const malados = await createTempItem(actor, {
        name: "Held Spirit", type: "malados", system: { spiritName: "Held Spirit", essenceRating: 4 }
      });
      const charm = await charmFor(actor, { transfersMalados: true });
      stubDialogV2("prompt", [{ maladosId: malados.id, allyId: ally.id }]);

      assert.equal(await charm.activateCharm({ skipXpConfirm: true }), true);

      assert.isFalse(actor.items.some(i => i.type === "malados"), "caster no longer holds it");
      const moved = ally.items.find(i => i.type === "malados");
      assert.ok(moved, "ally holds a malados");
      assert.equal(moved.name, "Held Spirit");
      assert.equal(moved.system.essenceRating, 4, "essence rating copied");
    });

    // Fails if: grantsBackground stops creating the flagged background on the ally or the tracking effect on the caster, or toggle-off stops deleting the ally's background.
    it("[CHARM-EFFECT-16] grantsBackground gives the ally a temporary background that toggle-off removes", async function () {
      const actor = await setupActor("Effect Grant Actor");
      const { ally } = await circleWithAlly("Effect Grant Ally");
      const charm = await charmFor(actor, { duration: "oneScene", grantsBackground: true });
      stubDialogV2("prompt", [{ allyId: ally.id, bgName: "Quench Boon", rating: 2 }]);

      assert.equal(await charm.activateCharm({ skipXpConfirm: true }), true);

      const bg = ally.items.find(i => i.type === "background" && i.name === "Quench Boon");
      assert.ok(bg, "background created on the ally");
      assert.equal(bg.system.value, 2);
      assert.equal(bg.getFlag("exalted2e", "casterActorId"), actor.id, "flag points back at the caster");
      const tracker = actor.effects.find(e => e.flags?.exalted2e?.charmSource === charm.id
        && e.flags.exalted2e.grantedBackgroundRef?.backgroundItemId === bg.id);
      assert.ok(tracker, "tracking effect on the caster");

      assert.equal(await charm.activateCharm({ skipXpConfirm: true }), true, "toggle off");
      await waitFor(() => !ally.items.get(bg.id));
      assert.isFalse(actor.effects.some(e => e.flags?.exalted2e?.charmSource === charm.id), "tracking effect removed");
    });

    // Fails if: linksNpcCompanion stops creating the tracking effect for the chosen NPC, or toggle-off leaves the effect or the NPC's token on the scene.
    it("[CHARM-EFFECT-17] linksNpcCompanion tracks the NPC and toggle-off dismisses its token", async function () {
      const actor = await setupActor("Effect Link Actor");
      const npc = await Actor.create({ name: "Effect Companion NPC", type: "npc" });
      register(npc);
      const scene = canvas?.scene ?? null;
      const token = scene ? await placeToken(npc, scene) : null;
      const charm = await charmFor(actor, { duration: "oneScene", linksNpcCompanion: true });
      stubDialogV2("prompt", [npc.id]);

      assert.equal(await charm.activateCharm({ skipXpConfirm: true }), true);

      const tracker = actor.effects.find(e => e.flags?.exalted2e?.linkedNpcActorId === npc.id);
      assert.ok(tracker, "tracking effect for the NPC");
      assert.equal(tracker.flags.exalted2e.charmSource, charm.id);

      assert.equal(await charm.activateCharm({ skipXpConfirm: true }), true, "toggle off");
      await waitFor(() => !actor.effects.some(e => e.flags?.exalted2e?.linkedNpcActorId === npc.id));
      if (scene && token) {
        await waitFor(() => !scene.tokens.some(t => t.actorId === npc.id));
      }
    });
  });

  // ── Mastery, perfect defense, FoI, Blasphemy, cooperation ──────────────

  describe("charm activation: commitments and special costs", function () {
    hooks();

    // Fails if: the Infinite Mastery commitment stops costing its commitment plus the base cost, or toggle-off stops restoring both and removing the commitment effect.
    it("[CHARM-EFFECT-18] Infinite Mastery commits motes on activation and toggle-off restores them", async function () {
      const actor = await setupActor("Effect Mastery Actor", { "system.exaltType": "solar" });
      const start = actor.system.motes.peripheral.value;
      const charm = await charmFor(actor, {
        duration: "indefinite", excellency: "infiniteMastery", ability: "melee", cost: { formula: "2m" }
      });
      stubDialogV2("prompt", [{ commitment: 3, pool: "peripheral" }]);

      assert.equal(await charm.activateCharm({ skipXpConfirm: true }), true);

      const ae = actor.effects.find(e => e.flags?.exalted2e?.charmSource === charm.id
        && "masteryCommitment" in e.flags.exalted2e);
      assert.ok(ae, "mastery commitment effect created");
      assert.equal(ae.flags.exalted2e.masteryCommitment, 3);
      assert.equal(ae.flags.exalted2e.baseCostMotes, 2);
      assert.equal(actor.system.motes.peripheral.value, start - 5, "3 committed + 2 base cost");

      assert.equal(await charm.activateCharm({ skipXpConfirm: true }), true, "toggle off");
      await waitFor(() => !actor.effects.some(e => e.flags?.exalted2e?.charmSource === charm.id));
      assert.equal(actor.system.motes.peripheral.value, start, "commitment and base cost restored");
    });

    // Fails if: an Infinite Mastery charm with the real open-ended cost (2m+) opens a second mote-amount prompt after the commitment prompt, or charges the amount twice.
    it("[CHARM-EFFECT-30] Infinite Mastery with an open-ended cost asks only for the commitment", async function () {
      const actor = await setupActor("Effect Mastery Plus Actor", { "system.exaltType": "solar" });
      const start = actor.system.motes.peripheral.value;
      const charm = await charmFor(actor, {
        duration: "indefinite", excellency: "infiniteMastery", ability: "melee", cost: { formula: "2m+, 1wp" }
      });
      stubDialogV2("prompt", [{ commitment: 3, pool: "peripheral" }]);
      stubDialogV2("wait", []); // throws if a second picker opens
      const bucket = [];
      assert.equal(await charm.activateCharm({ skipXpConfirm: true, ledgerBucket: bucket }), true);
      assert.equal(actor.system.motes.peripheral.value, start - 5, "3 committed + 2 base cost, charged once");
      assert.equal(bucket[0]?.ledger?.masteryCommitted, 3, "the ledger records the extra committed motes, so the card and Undo include them");
    });

    // Fails if: choosing the Personal pool in the Infinite Mastery prompt still draws from Peripheral, or toggle-off restores the wrong pool.
    it("[CHARM-EFFECT-31] Infinite Mastery commits from the chosen pool and toggle-off restores it there", async function () {
      const actor = await setupActor("Effect Mastery Personal Actor", { "system.exaltType": "solar" });
      const startPers = actor.system.motes.personal.value;
      const startPeri = actor.system.motes.peripheral.value;
      const charm = await charmFor(actor, {
        duration: "indefinite", excellency: "infiniteMastery", ability: "melee", cost: { formula: "2m" }
      });
      stubDialogV2("prompt", [{ commitment: 3, pool: "personal" }]);
      const bucket = [];
      assert.equal(await charm.activateCharm({ skipXpConfirm: true, ledgerBucket: bucket }), true);
      const ae = actor.effects.find(e => e.flags?.exalted2e?.charmSource === charm.id && "masteryCommitment" in e.flags.exalted2e);
      assert.equal(ae.flags.exalted2e.masteryPool, "personal");
      assert.equal(actor.system.motes.personal.value, startPers - 3, "commitment taken from Personal");
      assert.equal(actor.system.motes.peripheral.value, startPeri - 2, "base cost still from Peripheral");
      assert.equal(bucket[0]?.ledger?.masteryPool, "personal");
      assert.equal(await charm.activateCharm({ skipXpConfirm: true }), true, "toggle off");
      await waitFor(() => !actor.effects.some(e => e.flags?.exalted2e?.charmSource === charm.id));
      assert.equal(actor.system.motes.personal.value, startPers, "commitment returns to Personal");
      assert.equal(actor.system.motes.peripheral.value, startPeri, "base cost returns to Peripheral");
    });

    // Fails if: cancelling the mastery commitment dialog still activates the charm or spends motes.
    it("[CHARM-EFFECT-19] cancelling the Infinite Mastery dialog aborts with nothing spent", async function () {
      const actor = await setupActor("Effect Mastery Cancel Actor", { "system.exaltType": "solar" });
      const charm = await charmFor(actor, {
        duration: "indefinite", excellency: "infiniteMastery", ability: "melee", cost: { formula: "2m" }
      });
      stubDialogV2("prompt", [null]);

      assert.equal(await charm.activateCharm({ skipXpConfirm: true }), false);

      assert.equal(actor.system.motes.peripheral.value, 20, "no motes spent");
      assert.isFalse(actor.effects.some(e => e.flags?.exalted2e?.charmSource === charm.id), "no commitment effect");
      assert.isFalse(charm.system.active, "charm stays inactive");
    });

    // Fails if: a sustained perfect-defense charm stops creating its tracking effect on toggle-on, or leaves it after toggle-off.
    it("[CHARM-EFFECT-20] a sustained perfect-defense charm adds its effect on toggle-on and removes it on toggle-off", async function () {
      const actor = await setupActor("Effect PD Actor");
      const charm = await charmFor(actor, { duration: "oneScene", perfectDefenseType: "dodge" });

      assert.equal(await charm.activateCharm({ skipXpConfirm: true }), true);
      const ae = actor.effects.find(e => e.flags?.exalted2e?.sustainedPerfectDefense && e.flags.exalted2e.charmSource === charm.id);
      assert.ok(ae, "perfect-defense effect created");
      assert.equal(ae.flags.exalted2e.sustainedPerfectDefense.type, "dodge");
      assert.isFalse(ae.disabled, "effect is live");

      assert.equal(await charm.activateCharm({ skipXpConfirm: true }), true, "toggle off");
      await waitFor(() => !actor.effects.some(e => e.flags?.exalted2e?.sustainedPerfectDefense));
      assert.isFalse(charm.system.active);
    });

    // Fails if: Flaw of Invulnerability selection stops adding the picked option to the charm, or the XP is not spent after the selection.
    it("[CHARM-EFFECT-21] an XP-cost FoI charm records the picked flaw and spends the XP", async function () {
      const actor = await setupActor("Effect FoI Actor", { "system.exaltType": "solar" });
      withFoiTypes("solar", [{ key: "fire", label: "Fire" }, { key: "ice", label: "Ice" }]);
      const charm = await charmFor(actor, { hasFoi: true, cost: { formula: "1xp" } });
      stubDialogV2("confirm", [true]);
      const { calls } = stubDialogV2("prompt", ["ice"]);

      assert.equal(await charm.activateCharm(), true);

      assert.include(calls[0].content, 'value="fire"');
      assert.include(calls[0].content, 'value="ice"');
      assert.deepEqual(
        charm.system.flawsOfInvulnerability.map(f => ({ type: f.type, label: f.label })),
        [{ type: "ice", label: "Ice" }]
      );
      assert.equal(actor.system.experience.value, 29, "1 XP spent");
    });

    // Fails if: an exalt type with no listed FoI options stops offering the free-text flaw prompt.
    it("[CHARM-EFFECT-22] with no FoI options for the exalt type the player types a custom flaw", async function () {
      const actor = await setupActor("Effect FoI Custom Actor", { "system.exaltType": "solar" });
      withFoiTypes("solar", []);
      const charm = await charmFor(actor, { hasFoi: true, cost: { formula: "1xp" } });
      stubDialogV2("confirm", [true]);
      stubDialogV2("prompt", ["Weak to moonlight"]);

      assert.equal(await charm.activateCharm(), true);

      const flaws = charm.system.flawsOfInvulnerability;
      assert.equal(flaws.length, 1);
      assert.equal(flaws[0].type, "custom");
      assert.equal(flaws[0].label, "Weak to moonlight");
    });

    // Fails if: cancelling the FoI selection still spends XP or activates the charm.
    it("[CHARM-EFFECT-23] cancelling the FoI selection aborts with no XP spent and no flaw recorded", async function () {
      const actor = await setupActor("Effect FoI Cancel Actor", { "system.exaltType": "solar" });
      withFoiTypes("solar", [{ key: "fire", label: "Fire" }]);
      const charm = await charmFor(actor, { hasFoi: true, cost: { formula: "1xp" } });
      stubDialogV2("confirm", [true]);
      stubDialogV2("prompt", [null]);

      assert.equal(await charm.activateCharm(), false);

      assert.equal(actor.system.experience.value, 30, "XP untouched");
      assert.equal(charm.system.flawsOfInvulnerability.length, 0);
    });

    // Fails if: when every listed flaw is already owned the charm stops alerting and refusing instead of spending XP.
    it("[CHARM-EFFECT-24] when every FoI option is already owned the charm alerts and aborts", async function () {
      const actor = await setupActor("Effect FoI Owned Actor", { "system.exaltType": "solar" });
      withFoiTypes("solar", [{ key: "fire", label: "Fire" }]);
      const charm = await charmFor(actor, {
        hasFoi: true, cost: { formula: "1xp" },
        flawsOfInvulnerability: [{ type: "fire", label: "Fire" }]
      });
      stubDialogV2("confirm", [true]);
      const { calls } = stubDialogV2("alert", [undefined]);

      assert.equal(await charm.activateCharm(), false);

      assert.equal(calls.length, 1, "alert shown");
      assert.equal(actor.system.experience.value, 30, "XP untouched");
    });

    // Fails if: an Infernal activating a Blasphemy charm stops posting the GM-whispered alert, or non-Infernals start triggering it.
    it("[CHARM-EFFECT-25] a Blasphemy charm posts a GM whisper for an Infernal only", async function () {
      const infernal = await setupActor("Effect Infernal Actor", { "system.exaltType": "infernal" });
      const solar    = await setupActor("Effect Solar Actor",    { "system.exaltType": "solar" });
      const iCharm = await charmFor(infernal, { name: "Quench Blasphemy Infernal", keywords: ["Blasphemy"] });
      const sCharm = await charmFor(solar,    { name: "Quench Blasphemy Solar",    keywords: ["Blasphemy"] });
      const alertFor = charm => game.messages.find(m =>
        !messageIds.has(m.id) && (m.whisper?.length ?? 0) > 0 && m.content.includes(charm.name));

      assert.equal(await sCharm.activateCharm({ skipXpConfirm: true }), true);
      assert.isUndefined(alertFor(sCharm), "no alert for a Solar");

      assert.equal(await iCharm.activateCharm({ skipXpConfirm: true }), true);
      const alert = alertFor(iCharm);
      assert.ok(alert, "alert posted for the Infernal");
      const gmIds = game.users.filter(u => u.isGM).map(u => u.id);
      assert.sameMembers(alert.whisper, gmIds, "whispered to the GMs only");
    });

    // Fails if: a supporter who cannot pay stops being skipped with a warning, or still counts toward cooperation.
    it("[CHARM-EFFECT-26] a cooperation supporter who cannot pay is skipped with a warning", async function () {
      const lead = await setupActor("Effect Coop Lead", { "system.exaltType": "terrestrial" });
      const poor = await setupActor("Effect Coop Poor", {
        "system.motes.peripheral.value": 0, "system.motes.personal.value": 0
      });
      const charm = await charmFor(lead, { keywords: ["Cooperative"], duration: "oneScene", cost: { formula: "3m" } });
      await stubCooperativeCharmDialog([{ supporters: [poor] }]);
      const warns = stubNotify("warn");
      const pool = a => a.system.motes.peripheral.value + a.system.motes.personal.value;
      const startPool = pool(lead);

      assert.equal(await charm.activateCharm({ skipXpConfirm: true }), true);

      assert.isTrue(
        warns.some(c => c[0] === game.i18n.format("EX2E.CooperationSpendFailed", { name: poor.name })),
        "spend-failed warning names the supporter"
      );
      assert.isNull(ledgerOf(charm).cooperation, "no supporter counted");
      // The lead pays the base 3m plus any aspect/foreign surcharge the test charm carries (the supporter pays only the base).
      const surcharge = getOutOfAspectSurcharge(lead, charm) + getForeignCharmSurcharge(lead, charm) + getCelestialMASurcharge(lead, charm);
      assert.equal(startPool - pool(lead), 3 + surcharge, "lead paid 3m plus surcharge (both pools together)");
    });
  });

  // ── Active upgrade tiers ────────────────────────────────────────────────

  describe("charm activation: active upgrade tier selection", function () {
    hooks();

    const activeTier = {
      label: "Active Boost", essenceRequired: 1, autoApply: true, passive: false, gateRequiresAll: true,
      abilityGate: { min: 0 }, attributeGate: { min: 0 }, cost: { formula: "1m" }
    };

    async function tierSetup(name) {
      const actor = await setupActor(name);
      const charm = await charmFor(actor, { cost: { formula: "2m" }, upgradeTiers: [activeTier] });
      const { TierSelectionDialog } = await import("../../../module/apps/tier-selection-dialog.mjs");
      return { actor, charm, TierSelectionDialog };
    }

    // Fails if: a selected active tier's cost stops being appended to the base cost, or the tier stops being listed in ledger.tiersApplied.
    it("[CHARM-EFFECT-27] choosing an active tier adds its cost and records it in the ledger", async function () {
      const { actor, charm, TierSelectionDialog } = await tierSetup("Effect Tier Actor");
      const tier = charm.system.toObject().upgradeTiers[0];
      const queue = stubDialog(TierSelectionDialog, { returnSequence: [{ standard: false, tier }] });

      assert.equal(await charm.activateCharm({ skipXpConfirm: true }), true);

      assert.equal(queue.length, 0, "tier dialog opened once");
      assert.equal(actor.system.motes.peripheral.value, 17, "2m base + 1m tier");
      assert.deepEqual(ledgerOf(charm).tiersApplied, [{ label: "Active Boost", type: "active" }]);
    });

    // Fails if: choosing the standard (no tier) option still charges the tier or lists it as applied.
    it("[CHARM-EFFECT-28] choosing the standard option spends only the base cost", async function () {
      const { actor, charm, TierSelectionDialog } = await tierSetup("Effect Tier Std Actor");
      stubDialog(TierSelectionDialog, { returnSequence: [{ standard: true }] });

      assert.equal(await charm.activateCharm({ skipXpConfirm: true }), true);

      assert.equal(actor.system.motes.peripheral.value, 18, "2m base only");
      assert.deepEqual(ledgerOf(charm).tiersApplied, []);
    });

    // Fails if: closing the tier dialog still activates the charm or spends motes.
    it("[CHARM-EFFECT-29] cancelling the tier dialog aborts activation with nothing spent", async function () {
      const { actor, charm, TierSelectionDialog } = await tierSetup("Effect Tier Cancel Actor");
      stubDialog(TierSelectionDialog, { returnSequence: [null] });

      assert.equal(await charm.activateCharm({ skipXpConfirm: true }), false);

      assert.equal(actor.system.motes.peripheral.value, 20, "nothing spent");
      assert.isNull(chatMessageByFlag("charmActivation", v => v?.charmId === charm.id), "no card");
    });
  });
}
