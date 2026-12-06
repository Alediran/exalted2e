import { assertTestWorld }       from "../_helpers/world.mjs";
import { sweep }                 from "../_helpers/cleanup.mjs";
import { createTempCharacter }   from "../_helpers/actors.mjs";
import { createTempCharm }       from "../_helpers/charms.mjs";
import { deleteNewMessages, waitFor } from "../_helpers/wait.mjs";
import { settlePendingItemHooks } from "../../../module/documents/item.mjs";

const BASE_UID = "QUENCH-ENH-BASE";

async function setupActor(name) {
  const actor = await createTempCharacter({ name });
  await actor.update({
    "system.essence.value":          5,
    "system.motes.peripheral.value": 20,
    "system.motes.peripheral.max":   20
  });
  return actor;
}

/** A sustained base charm with a known charmUid, and no effects of its own. */
function baseCharm(actor) {
  return createTempCharm(actor, {
    name: "Enhance Base Charm", charmType: "simple", duration: "oneScene",
    cost: { formula: "—" }, charmUid: BASE_UID
  });
}

/** A permanent charm that adds +bashing soak, but only while the base charm is active. */
function enhancerCharm(actor, bashing = 2) {
  return createTempCharm(actor, {
    name: "Enhance Permanent Charm", charmType: "simple", duration: "permanent",
    cost: { formula: "—" }, enhancesCharmUid: BASE_UID,
    soakBonus: { enabled: true, bashing }
  });
}

/** The synthesised effect an enhancer owns on the actor, or undefined. */
function enhancerAE(actor, enhancer) {
  return actor.effects.find(e => e.flags?.exalted2e?.charmSource === enhancer.id && e.flags.exalted2e.synthAE);
}

function soakValue(ae) {
  return ae?.changes?.find(c => c.key === "system.bonuses.soakBashing")?.value;
}

export function registerCharmEnhances(context) {
  const { describe, it, before, afterEach, assert } = context;

  describe("enhancing permanent charms (enhancesCharmUid)", function () {
    let messageIds;
    before(() => { assertTestWorld(); messageIds = new Set(game.messages.map(m => m.id)); });
    afterEach(async () => {
      await settlePendingItemHooks();
      await sweep();
      await deleteNewMessages(messageIds);
    });

    // Fails if: an enhancer's effect is created while its base charm is inactive, is not created when the base turns on, or survives the base turning off.
    it("[CHARM-ENHANCE-01] the enhancer's effect exists only while the base charm is active", async function () {
      const actor = await setupActor("Enhance Toggle Actor");
      const base = await baseCharm(actor);
      const enhancer = await enhancerCharm(actor);
      await settlePendingItemHooks();
      assert.isUndefined(enhancerAE(actor, enhancer), "no effect while the base is inactive");

      assert.equal(await base.activateCharm({ skipXpConfirm: true }), true, "base on");
      const ae = enhancerAE(actor, enhancer);
      assert.ok(ae, "enhancer effect created when the base activates");
      assert.equal(ae.flags.exalted2e.enhancesCharmUid, BASE_UID, "effect is tagged with the base uid");
      assert.equal(soakValue(ae), "2", "+2 bashing soak");

      assert.equal(await base.activateCharm({ skipXpConfirm: true }), true, "base off");
      await waitFor(() => !enhancerAE(actor, enhancer));
      assert.isFalse(base.system.active);
    });

    // Fails if: adding a permanent enhancer to an actor whose base charm is already active stops creating the effect right away.
    it("[CHARM-ENHANCE-02] an enhancer added while the base is active gets its effect immediately", async function () {
      const actor = await setupActor("Enhance Late Actor");
      const base = await baseCharm(actor);
      await base.update({ "system.active": true });

      const enhancer = await enhancerCharm(actor);
      await waitFor(() => enhancerAE(actor, enhancer));

      assert.equal(soakValue(enhancerAE(actor, enhancer)), "2");
    });

    // Fails if: editing an enhancer stops rebuilding its effect while the base is active, or rebuilds one while the base is inactive.
    it("[CHARM-ENHANCE-03] editing the enhancer re-syncs its effect only while the base is active", async function () {
      const actor = await setupActor("Enhance Resync Actor");
      const base = await baseCharm(actor);
      await base.update({ "system.active": true });
      const enhancer = await enhancerCharm(actor, 2);
      await waitFor(() => enhancerAE(actor, enhancer));

      // On a timeout, say what the actor really holds instead of a bare "never truthy".
      const state = () => JSON.stringify({
        baseActive: base.system.active,
        effects: actor.effects.map(e => ({ name: e.name, charmSource: e.flags?.exalted2e?.charmSource === enhancer.id ? "enhancer" : e.flags?.exalted2e?.charmSource, synthAE: e.flags?.exalted2e?.synthAE, soak: soakValue(e) }))
      });
      const until = async (predicate, what) => {
        try { await waitFor(predicate); } catch (err) { assert.fail(`${what}; state: ${state()}`); }
      };

      await enhancer.update({ "system.soakBonus.bashing": 3 });
      await settlePendingItemHooks();
      await until(() => Number(soakValue(enhancerAE(actor, enhancer))) === 3, "the rebuilt effect never showed +3 soak");
      assert.equal(actor.effects.filter(e => e.flags?.exalted2e?.charmSource === enhancer.id).length, 1,
        "stale effect replaced, not duplicated");

      await base.update({ "system.active": false });
      await enhancer.update({ "system.soakBonus.bashing": 4 });
      await settlePendingItemHooks();
      await until(() => !enhancerAE(actor, enhancer), "the stale effect was not removed while the base is inactive");
      assert.isUndefined(enhancerAE(actor, enhancer), "stale effect removed and not rebuilt with the base inactive");
    });
  });
}
