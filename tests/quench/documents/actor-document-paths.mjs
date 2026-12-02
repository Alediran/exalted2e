import { assertTestWorld }        from "../_helpers/world.mjs";
import { sweep, register }        from "../_helpers/cleanup.mjs";
import { createTempCharacter }    from "../_helpers/actors.mjs";
import { createTempCharm }        from "../_helpers/charms.mjs";
import { stubDialogV2, stubNotify } from "../_helpers/stubs.mjs";
import { waitFor, deleteNewMessages } from "../_helpers/wait.mjs";

/** Essence-5 character (derived mote maxima stay above the persisted pools). */
async function essence5(name, extra = {}) {
  const actor = await createTempCharacter({ name });
  await actor.update({ "system.essence.value": 5, ...extra });
  return actor;
}

export function registerActorDocumentPaths(context) {
  const { describe, it, before, beforeEach, afterEach, assert } = context;

  describe("ExaltedActor document paths", function () {
    let beforeIds;
    before(assertTestWorld);
    beforeEach(() => { beforeIds = new Set(game.messages.map(m => m.id)); });
    afterEach(async () => { await sweep(); await deleteNewMessages(beforeIds); });

    // Fails if: crippling injury penalties stop adding to physical internal penalties (or leak into other categories).
    it("[DOC-ACTORPATHS-01] crippling injuries add their penalty to physical internal penalties only", async function () {
      const actor = await essence5("Q-AP-Cripple");
      assert.equal(actor.internalPenaltyFor("physical"), 0, "precondition: no penalties");
      await actor.update({
        "system.cripplingInjuries": [
          { type: "leg", description: "Broken leg", penalty: 2 },
          { type: "arm", description: "Broken arm", penalty: 1 }
        ]
      });
      assert.equal(actor.internalPenaltyFor("physical"), 3, "2 + 1");
      assert.equal(actor.internalPenaltyFor("mental"), 0, "mental unaffected");
    });

    // Fails if: mdvPenaltyTotal stops summing MDV penalty effects or stops honouring mdvImmunities.
    it("[DOC-ACTORPATHS-02] mdvPenaltyTotal sums MDV penalties and skips immune types", async function () {
      const actor = await essence5("Q-AP-MDV");
      await actor.createEmbeddedDocuments("ActiveEffect", [
        { name: "Emotion", transfer: false, flags: { exalted2e: { mdvPenalty: { type: "emotion", value: 2 } } } },
        { name: "Compulsion", transfer: false, flags: { exalted2e: { mdvPenalty: { type: "compulsion", value: 1 } } } }
      ]);
      assert.equal(actor.mdvPenaltyTotal, 3, "2 + 1");
      await actor.setFlag("exalted2e", "mdvImmunities", ["emotion"]);
      assert.equal(actor.mdvPenaltyTotal, 1, "emotion immunity skips its 2");
    });

    // Fails if: onslaughtToDVPenalty charms stop stamping the second "onslaught-dv" penalty alongside the normal onslaught.
    it("[DOC-ACTORPATHS-03] addOnslaught also stamps onslaught-dv for an onslaughtToDVPenalty charm", async function () {
      const actor = await essence5("Q-AP-Onslaught");
      await createTempCharm(actor, {
        name: "Onslaught Bleeds DV", charmType: "permanent", duration: "permanent", onslaughtToDVPenalty: true
      });
      await actor.addOnslaught();
      const types = actor.effects.map(e => e.flags?.exalted2e?.dvPenalty?.type).filter(Boolean).sort();
      assert.deepEqual(types, ["onslaught", "onslaught-dv"]);
    });

    // Fails if: mote recovery stops routing "recoverPersonal" to the personal pool for the actor itself.
    it("[DOC-ACTORPATHS-04] moteRecovery recoverPersonal refills the personal pool on the trigger event", async function () {
      const actor = await essence5("Q-AP-RecoverSelf", { "system.motes.personal.value": 3 });
      await createTempCharm(actor, {
        name: "Gathering", duration: "permanent",
        moteRecovery: { enabled: true, event: "onDamageReceived", action: "recoverPersonal", formula: "2", source: "self" }
      });
      await actor._fireRecoveryEvent("onDamageReceived");
      assert.equal(actor.system.motes.personal.value, 5, "3 + 2");
    });

    // Fails if: fromTarget mote recovery stops draining the TARGET's pool (and leaves the actor's own pool alone).
    it("[DOC-ACTORPATHS-05] moteRecovery fromTarget spends the target's peripheral motes", async function () {
      const actor  = await essence5("Q-AP-Drainer", { "system.motes.peripheral.value": 10 });
      const target = await essence5("Q-AP-Drained", { "system.motes.peripheral.value": 20 });
      await createTempCharm(actor, {
        name: "Soul Drinker", duration: "permanent",
        moteRecovery: { enabled: true, event: "onKill", action: "recoverPeripheral", formula: "4", source: "fromTarget" }
      });
      await actor._fireRecoveryEvent("onKill", target);
      assert.equal(target.system.motes.peripheral.value, 16, "target spent 4");
      assert.equal(actor.system.motes.peripheral.value, 10, "actor's own pool untouched by the fromTarget branch");
    });

    // Fails if: willpowerRecovery stops restoring Willpower on its event.
    it("[DOC-ACTORPATHS-06] willpowerRecovery restores Willpower on the trigger event", async function () {
      const actor = await essence5("Q-AP-WP", { "system.willpower.max": 8, "system.willpower.value": 5 });
      await createTempCharm(actor, {
        name: "Second Wind", duration: "permanent",
        willpowerRecovery: { enabled: true, event: "onDamageReceived", formula: "2" }
      });
      await actor._fireRecoveryEvent("onDamageReceived");
      assert.equal(actor.system.willpower.value, 7, "5 + 2");
    });

    // Fails if: virtueRecovery stops clearing the channeled flag of the named virtue.
    it("[DOC-ACTORPATHS-07] virtueRecovery resets a channeled virtue", async function () {
      const actor = await essence5("Q-AP-Virtue", { "system.virtues.valor.channeled": true });
      await createTempCharm(actor, {
        name: "Renewed Resolve", duration: "permanent",
        virtueRecovery: { enabled: true, virtue: "valor", event: "onDamageReceived" }
      });
      assert.equal(actor.system.virtues.valor.channeled, true, "precondition");
      await actor._fireRecoveryEvent("onDamageReceived");
      assert.equal(actor.system.virtues.valor.channeled, false);
    });

    // Fails if: Surging Essence Reactor stops offering the Attunement conversion, or stops crediting attunement motes when accepted.
    it("[DOC-ACTORPATHS-08] Surging Essence Reactor: accepting the prompt adds Attunement motes, not Overdrive", async function () {
      const actor = await essence5("Q-AP-SER", { "system.attunementMotes": 1 });
      await createTempCharm(actor, {
        name: "Surging Reactor", charmType: "permanent", duration: "permanent", convertsOverdriveToAttunement: true
      });
      const dlg = stubDialogV2("confirm", [true]);
      const overdriveBefore = actor.system.motes.peripheral.overdrive ?? 0;
      await actor.addOverdriveMotes(4);
      assert.equal(dlg.calls.length, 1, "one confirm shown");
      assert.equal(actor.system.attunementMotes, 5, "1 + 4 attunement motes");
      assert.equal(actor.system.motes.peripheral.overdrive ?? 0, overdriveBefore, "no overdrive gained");
    });

    // Fails if: declining the Surging Essence Reactor prompt stops falling through to normal Overdrive gain.
    it("[DOC-ACTORPATHS-09] Surging Essence Reactor: declining the prompt gains Overdrive", async function () {
      const actor = await essence5("Q-AP-SER2", { "system.attunementMotes": 1 });
      await createTempCharm(actor, {
        name: "Surging Reactor", charmType: "permanent", duration: "permanent", convertsOverdriveToAttunement: true
      });
      stubDialogV2("confirm", [false]);
      const overdriveBefore = actor.system.motes.peripheral.overdrive ?? 0;
      await actor.addOverdriveMotes(4);
      assert.equal(actor.system.motes.peripheral.overdrive, overdriveBefore + 4);
      assert.equal(actor.system.attunementMotes, 1, "attunement motes unchanged");
    });

    // Fails if: installing an Alchemical module with an essence commitment stops asking for confirmation, or installs after a decline.
    it("[DOC-ACTORPATHS-10] installCharm with an essence commitment: decline keeps it uninstalled, accept installs", async function () {
      const actor = await createTempCharacter({ name: "Q-AP-Install" });
      await actor.update({ "system.exaltType": "alchemical" });
      const charm = await createTempCharm(actor, { name: "Heavy Module", ability: "strength", essenceCommitment: 2 });
      const dlg = stubDialogV2("confirm", [false, true]);
      await actor.installCharm(charm.id);
      assert.equal(dlg.calls.length, 1, "confirm shown");
      assert.equal(charm.system.installed, false, "declined: not installed");
      await actor.installCharm(charm.id);
      await waitFor(() => actor.items.get(charm.id).system.installed === true);
      assert.equal(actor.items.get(charm.id).system.installed, true, "accepted: installed");
    });

    // Fails if: _swapAnimaPower stops removing the flagged anima power item from actors that no longer have a caste / are mortal.
    it("[DOC-ACTORPATHS-11] _swapAnimaPower deletes the anima power item of a casteless mortal", async function () {
      if (!game.user.isGM) this.skip();
      const actor = await createTempCharacter({ name: "Q-AP-Anima" });
      await actor.update({ "system.exaltType": "mortal" });
      const [power] = await actor.createEmbeddedDocuments("Item", [{
        name: "Quench Anima Power", type: "meritflaw", flags: { exalted2e: { animaPower: true } }
      }]);
      register(power);
      assert.ok(actor.items.get(power.id), "precondition: power item present");
      await actor._swapAnimaPower();
      await waitFor(() => !actor.items.get(power.id));
      assert.notOk(actor.items.get(power.id), "anima power removed");
    });

    // Fails if: applyAttunementMotes stops warning and returning null when the artifact's attunement cost is already covered.
    it("[DOC-ACTORPATHS-12] applyAttunementMotes on an already-covered artifact: info notice and null", async function () {
      const actor = await essence5("Q-AP-Attune", { "system.attunementMotes": 5 });
      const [weapon] = await actor.createEmbeddedDocuments("Item", [{
        name: "Covered Artifact", type: "weapon",
        system: { artifact: true, attunementCost: 3, attunementMotesCover: 3 }
      }]);
      register(weapon);
      const infos = stubNotify("info");
      const result = await actor.applyAttunementMotes(weapon.id);
      assert.equal(result, null);
      assert.equal(infos.length, 1, "already-covered info notice");
      assert.equal(actor.system.attunementMotes, 5, "attunement pool untouched");
    });
  });
}
