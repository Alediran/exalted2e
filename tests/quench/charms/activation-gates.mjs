import { assertTestWorld }       from "../_helpers/world.mjs";
import { sweep, cleanupOnAfter } from "../_helpers/cleanup.mjs";
import { createTempCharacter }   from "../_helpers/actors.mjs";
import { createTempCharm }       from "../_helpers/charms.mjs";
import { chatMessageByFlag }     from "../_helpers/messages.mjs";
import { deleteNewMessages }     from "../_helpers/wait.mjs";
import { stubNotify, createFlagEffect } from "../_helpers/stubs.mjs";

/** Actor with a full mote pool so a refused activation is visible as "nothing spent". */
async function setupActor(name) {
  const actor = await createTempCharacter({ name });
  await actor.update({
    "system.essence.value":          5,
    "system.motes.peripheral.value": 20,
    "system.motes.peripheral.max":   20,
    "system.motes.personal.value":   10,
    "system.motes.personal.max":     10
  });
  return actor;
}

/** Charm with a 2m cost, so any spend that slips past a gate shows up in the pool. */
function gatedCharm(actor, extra = {}) {
  return createTempCharm(actor, {
    name: "Gate Test Charm", charmType: "simple", duration: "instant",
    cost: { formula: "2m" },
    ...extra
  });
}

/** Assert a refused activation: returned false, nothing spent, no activation card. */
function assertRefused(assert, actor, charm, ok) {
  assert.equal(ok, false, "activateCharm returns false");
  assert.equal(actor.system.motes.peripheral.value, 20, "peripheral motes untouched");
  assert.equal(actor.system.motes.personal.value,   10, "personal motes untouched");
  assert.isNull(
    chatMessageByFlag("charmActivation", v => v?.charmId === charm.id),
    "no activation card is posted"
  );
}

export function registerCharmActivationGates(context) {
  const { describe, it, before, afterEach, assert } = context;

  describe("charm activation gates", function () {
    let messageIds;
    before(() => { assertTestWorld(); messageIds = new Set(game.messages.map(m => m.id)); });
    afterEach(async () => { await sweep(); await deleteNewMessages(messageIds); });

    // Fails if: the ShapedOnly gate stops checking the "shaped" status, or lets the charm spend costs before refusing.
    it("[CHARM-GATE-01] ShapedOnly charm is refused with a warning unless the actor is Shaped", async function () {
      const actor = await setupActor("Gate Shaped Actor");
      const charm = await gatedCharm(actor, { keywords: ["ShapedOnly"] });
      const warns = stubNotify("warn");

      const ok = await charm.activateCharm({ skipXpConfirm: true });

      assertRefused(assert, actor, charm, ok);
      assert.equal(warns.length, 1, "one warning");
      assert.equal(warns[0][0], game.i18n.format("EX2E.ShapedOnlyCharmForbidden", { name: charm.name }));
    });

    // Fails if: the ShapedOnly gate keeps refusing once the "shaped" status is present.
    it("[CHARM-GATE-02] ShapedOnly charm activates and spends once the actor is Shaped", async function () {
      const actor = await setupActor("Gate Shaped OK Actor");
      const charm = await gatedCharm(actor, { keywords: ["ShapedOnly"] });
      await actor.toggleStatusEffect("shaped", { active: true });
      assert.isTrue(actor.statuses.has("shaped"), "precondition: actor is Shaped");
      const warns = stubNotify("warn");

      const ok = await charm.activateCharm({ skipXpConfirm: true });

      assert.equal(ok, true);
      assert.equal(warns.length, 0, "no warning");
      assert.equal(actor.system.motes.peripheral.value, 18, "2m spent");
    });

    // Fails if: the gates stop being skipped when a sustained charm is turned OFF (turningOff must bypass them).
    it("[CHARM-GATE-03] a sustained ShapedOnly charm can always be turned off, even when no longer Shaped", async function () {
      const actor = await setupActor("Gate Off Actor");
      const charm = await gatedCharm(actor, { keywords: ["ShapedOnly"], duration: "oneScene" });
      await charm.update({ "system.active": true });
      const warns = stubNotify("warn");

      const ok = await charm.activateCharm({ skipXpConfirm: true });

      assert.equal(ok, true, "toggle-off succeeds");
      assert.equal(warns.length, 0, "gate not evaluated on toggle-off");
      assert.isFalse(charm.system.active, "charm is now inactive");
      assert.equal(actor.system.motes.peripheral.value, 20, "toggle-off is free");
    });

    // Fails if: the Axiomatic gate stops reading the creatureOfVoid flag from enabled effects.
    it("[CHARM-GATE-04] Axiomatic charm is refused for a creature of the Void", async function () {
      const actor = await setupActor("Gate Void Actor");
      const charm = await gatedCharm(actor, { keywords: ["Axiomatic"] });
      await createFlagEffect(actor, "Creature of Void", { creatureOfVoid: true });
      const warns = stubNotify("warn");

      const ok = await charm.activateCharm({ skipXpConfirm: true });

      assertRefused(assert, actor, charm, ok);
      assert.equal(warns.length, 1);
      assert.equal(warns[0][0], game.i18n.format("EX2E.AxiomaticForbiddenForVoid", { name: charm.name }));
    });

    // Fails if: the Axiomatic gate also counts DISABLED creatureOfVoid effects.
    it("[CHARM-GATE-05] Axiomatic charm ignores a disabled creatureOfVoid effect", async function () {
      const actor = await setupActor("Gate Void Disabled Actor");
      const charm = await gatedCharm(actor, { keywords: ["Axiomatic"] });
      await createFlagEffect(actor, "Creature of Void (off)", { creatureOfVoid: true }, { disabled: true });
      const warns = stubNotify("warn");

      const ok = await charm.activateCharm({ skipXpConfirm: true });

      assert.equal(ok, true);
      assert.equal(warns.length, 0);
      assert.equal(actor.system.motes.peripheral.value, 18);
    });

    // Fails if: the training gate stops matching trainingLedger entries by charmId, or lets a charm in training spend costs.
    it("[CHARM-GATE-06] a charm still in the training ledger cannot be activated", async function () {
      const actor = await setupActor("Gate Training Actor");
      const charm = await gatedCharm(actor);
      await actor.update({ "system.trainingLedger": [{ charmId: charm.id, charmName: charm.name, xpCost: 0 }] });
      const warns = stubNotify("warn");

      const ok = await charm.activateCharm({ skipXpConfirm: true });

      assertRefused(assert, actor, charm, ok);
      assert.equal(warns.length, 1);
      assert.equal(warns[0][0], game.i18n.format("EX2E.TrainingNotComplete", { name: charm.name }));

      // Training done: the entry is removed and activation works.
      await actor.update({ "system.trainingLedger": [] });
      assert.equal(await charm.activateCharm({ skipXpConfirm: true }), true, "activates after training");
    });

    // Fails if: the incompatible-charms gate stops matching the owned charm's charmUid, or reports through warn instead of error.
    it("[CHARM-GATE-07] a charm incompatible with an owned charm is refused with an error naming the owned charm", async function () {
      const actor = await setupActor("Gate Incompat Actor");
      const owned = await gatedCharm(actor, { name: "Owned Rival Charm", charmUid: "QUENCH-INCOMPAT-A" });
      const charm = await gatedCharm(actor, { name: "Incompatible Charm", incompatibleCharms: ["QUENCH-INCOMPAT-A"] });
      const errors = stubNotify("error");

      const ok = await charm.activateCharm({ skipXpConfirm: true });

      assertRefused(assert, actor, charm, ok);
      assert.equal(errors.length, 1);
      assert.equal(errors[0][0], game.i18n.format("EX2E.IncompatibleCharmOwned", { name: owned.name }));
    });

    // Fails if: the nativeOnly gate lets a charm through when the actor's exalt type has no native style matching the charm's style.
    it("[CHARM-GATE-08] a nativeOnly charm is refused with an error when its style is not native to the exalt type", async function () {
      const actor = await setupActor("Gate Native Actor");
      const noStyle = await gatedCharm(actor, { name: "Native No Style", nativeOnly: true });
      const wrongStyle = await gatedCharm(actor, {
        name: "Native Foreign Style", nativeOnly: true, martialArtsStyleName: "Quench Foreign Style"
      });
      const errors = stubNotify("error");

      assert.equal(await noStyle.activateCharm({ skipXpConfirm: true }), false, "no style name is refused");
      assert.equal(await wrongStyle.activateCharm({ skipXpConfirm: true }), false, "style not in the native list is refused");

      assert.equal(errors.length, 2, "one error per refusal");
      assert.equal(errors[0][0], game.i18n.format("EX2E.NativeCharmForbidden", { name: noStyle.name }));
      assert.equal(errors[1][0], game.i18n.format("EX2E.NativeCharmForbidden", { name: wrongStyle.name }));
      assert.equal(actor.system.motes.peripheral.value, 20, "nothing spent");
    });

    // Fails if: the Breeding gate stops refusing a charm whose minBreeding the actor does not meet.
    it("[CHARM-GATE-09] a charm with minBreeding the actor lacks is refused with a warning", async function () {
      const actor = await setupActor("Gate Breeding Actor");
      const charm = await gatedCharm(actor, { minBreeding: 3 });
      const warns = stubNotify("warn");

      const ok = await charm.activateCharm({ skipXpConfirm: true });

      assertRefused(assert, actor, charm, ok);
      assert.equal(warns.length, 1);
      assert.include(warns[0][0], "requires Breeding 3", "warning names the requirement");
    });

    // Fails if: the soft prerequisite check starts blocking activation, or stops warning with the missing prerequisite's label.
    it("[CHARM-GATE-10] an unmet prerequisite only warns: the charm still activates and spends", async function () {
      const actor = await setupActor("Gate Prereq Actor");
      const charm = await gatedCharm(actor, {
        prereqGroups: [{ alternatives: [{ type: "charm", charmName: "Quench Missing Prereq" }] }]
      });
      const warns = stubNotify("warn");

      const ok = await charm.activateCharm({ skipXpConfirm: true });

      assert.equal(ok, true, "activation is not blocked");
      assert.equal(warns.length, 1, "exactly one soft warning");
      assert.include(warns[0][0], charm.name);
      assert.include(warns[0][0], "Quench Missing Prereq", "warning lists the missing prerequisite");
      assert.equal(actor.system.motes.peripheral.value, 18, "2m spent");
    });

    // Fails if: the prerequisite check warns even when the actor owns a charm with the prerequisite's name.
    it("[CHARM-GATE-11] a satisfied prerequisite produces no warning", async function () {
      const actor = await setupActor("Gate Prereq OK Actor");
      await gatedCharm(actor, { name: "Quench Owned Prereq" });
      const charm = await gatedCharm(actor, {
        name: "Needs Owned Prereq",
        prereqGroups: [{ alternatives: [{ type: "charm", charmName: "Quench Owned Prereq" }] }]
      });
      const warns = stubNotify("warn");

      const ok = await charm.activateCharm({ skipXpConfirm: true });

      assert.equal(ok, true);
      assert.equal(warns.length, 0, "no prerequisite warning");
    });

    /** Give `target` a fixed dodge DV so the Touch contact roll always misses or always hits. */
    function pinDodgeDV(target, value) {
      Object.defineProperty(target, "currentDodgeDV", { value, configurable: true });
      cleanupOnAfter(() => { delete target.currentDodgeDV; });
    }

    // Fails if: the Touch gate lets a failed contact roll through, or spends costs before the roll resolves.
    it("[CHARM-GATE-12] Touch charm against a target the contact roll cannot beat is refused and spends nothing", async function () {
      const actor  = await setupActor("Gate Touch Actor");
      const target = await createTempCharacter({ name: "Gate Touch Target" });
      pinDodgeDV(target, 99);
      const charm = await gatedCharm(actor, { keywords: ["Touch"] });
      const warns = stubNotify("warn");

      const ok = await charm.activateCharm({ skipXpConfirm: true, explicitTargetActor: target });

      assertRefused(assert, actor, charm, ok);
      assert.equal(warns.length, 1);
      assert.equal(warns[0][0], game.i18n.format("EX2E.TouchKeywordFailed", { charm: charm.name, target: target.name }));
    });

    // Fails if: the Touch gate keeps refusing when the contact roll beats the target's dodge DV, or skips the success notice.
    it("[CHARM-GATE-13] Touch charm whose contact roll beats the target's DV activates and posts the success notice", async function () {
      const actor  = await setupActor("Gate Touch OK Actor");
      const target = await createTempCharacter({ name: "Gate Touch OK Target" });
      pinDodgeDV(target, -1); // any roll has successes >= 0 > -1
      const charm = await gatedCharm(actor, { keywords: ["Touch"] });
      const infos = stubNotify("info");

      const ok = await charm.activateCharm({ skipXpConfirm: true, explicitTargetActor: target });

      assert.equal(ok, true);
      const expected = game.i18n.format("EX2E.TouchKeywordSuccess", { charm: charm.name, target: target.name });
      assert.isTrue(infos.some(c => c[0] === expected), "success notice posted");
      assert.equal(actor.system.motes.peripheral.value, 18, "2m spent after contact");
    });
  });
}
