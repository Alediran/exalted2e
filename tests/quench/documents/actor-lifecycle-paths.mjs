import { assertTestWorld, getTestScene } from "../_helpers/world.mjs";
import { sweep, register }                from "../_helpers/cleanup.mjs";
import { createTempCharacter }            from "../_helpers/actors.mjs";
import { createTempCharm }                from "../_helpers/charms.mjs";
import { placeToken }                     from "../_helpers/scenes.mjs";
import { startTempCombat }                from "../_helpers/combat.mjs";
import { stubNotify }                     from "../_helpers/stubs.mjs";
import { stubUserTargets }                from "../_helpers/rolls.mjs";
import { waitFor, deleteNewMessages }     from "../_helpers/wait.mjs";

/** The world's Circle folder, or a registered temporary one when the world has none. */
async function circleFolder() {
  const { _getTheCircleFolder } = await import("../../../module/setup/seeders.mjs");
  const existing = _getTheCircleFolder();
  if (existing) return existing;
  return register(await Folder.create({
    name: "Quench Circle", type: "Actor", flags: { exalted2e: { theCircle: true } }
  }));
}

export function registerActorLifecyclePaths(context) {
  const { describe, it, before, beforeEach, afterEach, assert } = context;

  describe("actor lifecycle hooks", function () {
    let beforeIds;
    before(assertTestWorld);
    beforeEach(() => { beforeIds = new Set(game.messages.map(m => m.id)); });
    afterEach(async () => { await sweep(); await deleteNewMessages(beforeIds); });

    // Fails if: _applyStatusEffect stops honouring an active statusImmunity charm, or stops applying statuses to non-immune actors.
    it("[DOC-ACTORLIFE-01] _applyStatusEffect skips immune statuses and applies the others", async function () {
      const { _applyStatusEffect } = await import("../../../module/hooks/actor-lifecycle.mjs");
      const actor = await createTempCharacter({ name: "Q-AL-Immune" });
      await createTempCharm(actor, { name: "Iron Gut", duration: "indefinite", active: true, statusImmunity: ["Poison"] });
      const infos = stubNotify("info");
      await _applyStatusEffect(actor, "applyCrippling", "Poison");
      assert.notOk(actor.effects.some(e => e.flags?.exalted2e?.charmStatus === "Poison"), "immune: no Poison effect");
      assert.equal(infos.length, 0, "immune: no notice");
      await _applyStatusEffect(actor, "applyCrippling", "Sickness");
      assert.ok(actor.effects.some(e => e.flags?.exalted2e?.charmStatus === "Sickness"), "non-immune: effect created");
      assert.equal(infos.length, 1, "non-immune: one info notice");
    });

    // Fails if: creating an actor inside The Circle stops linking its prototype token and setting it Friendly.
    it("[DOC-ACTORLIFE-02] actor created inside The Circle gets a linked, Friendly prototype token", async function () {
      const circle = await circleFolder();
      const actor = register(await Actor.create({ name: "Q-AL-InCircle", type: "character", folder: circle.id }));
      assert.equal(actor.prototypeToken.actorLink, true, "linked");
      assert.equal(actor.prototypeToken.disposition, CONST.TOKEN_DISPOSITIONS.FRIENDLY, "Friendly");
    });

    // Fails if: moving an actor into / out of The Circle stops toggling the prototype token link and disposition.
    it("[DOC-ACTORLIFE-03] moving an actor into then out of The Circle flips the prototype token", async function () {
      const circle = await circleFolder();
      const actor = await createTempCharacter({ name: "Q-AL-Move" });
      await actor.update({
        "prototypeToken.actorLink": false,
        "prototypeToken.disposition": CONST.TOKEN_DISPOSITIONS.NEUTRAL
      });
      await actor.update({ folder: circle.id });
      assert.equal(actor.prototypeToken.actorLink, true, "into the Circle: linked");
      assert.equal(actor.prototypeToken.disposition, CONST.TOKEN_DISPOSITIONS.FRIENDLY, "into the Circle: Friendly");
      await actor.update({ folder: null });
      assert.equal(actor.prototypeToken.actorLink, false, "out of the Circle: unlinked");
      assert.equal(actor.prototypeToken.disposition, CONST.TOKEN_DISPOSITIONS.NEUTRAL, "out of the Circle: Neutral");
    });

    // Fails if: leaving a flux anima tier stops clearing the combatant's fluxNextFireTick.
    it("[DOC-ACTORLIFE-04] dropping out of a flux anima tier clears fluxNextFireTick", async function () {
      const actor = await createTempCharacter({ name: "Q-AL-FluxOut" });
      await actor.update({ "system.exaltType": "terrestrial", "system.essence.value": 3 });
      await placeToken(actor, getTestScene());
      const combat = await startTempCombat([actor]);
      const combatant = combat.combatants.find(c => c.actorId === actor.id);
      await actor.update({ "system.scenePeripheral": 11 }, { scenePeripheralBefore: 10 });
      await waitFor(() => combat.combatants.get(combatant.id)?.flags?.exalted2e?.fluxNextFireTick != null);
      await actor.update({ "system.scenePeripheral": 0 }, { scenePeripheralBefore: 11 });
      await waitFor(() => combat.combatants.get(combatant.id)?.flags?.exalted2e?.fluxNextFireTick == null);
      assert.equal(combat.combatants.get(combatant.id).flags?.exalted2e?.fluxNextFireTick, undefined);
    });

    // Fails if: Totemic flux stops hitting targeted non-Terrestrial characters for 1 lethal, or starts hitting Terrestrials.
    it("[DOC-ACTORLIFE-05] _applyFluxDamage (Totemic) hurts a targeted Solar for 1 lethal and spares a Terrestrial", async function () {
      const { _applyFluxDamage } = await import("../../../module/hooks/actor-lifecycle.mjs");
      const source = await createTempCharacter({ name: "Q-AL-FluxSrc" });
      const solar = await createTempCharacter({ name: "Q-AL-FluxSolar" });
      const terr  = await createTempCharacter({ name: "Q-AL-FluxTerr" });
      await solar.update({ "system.exaltType": "solar" });
      await terr.update({ "system.exaltType": "terrestrial" });
      stubUserTargets([solar, terr]);
      await _applyFluxDamage(source, "totemic");
      assert.equal(solar.system.health.lethal, 1, "Solar took 1 lethal");
      assert.equal(terr.system.health.lethal, 0, "Terrestrial spared");
    });

    // Fails if: Totemic flux with no region and no targeted tokens stops warning the GM.
    it("[DOC-ACTORLIFE-06] _applyFluxDamage with no targets warns instead of damaging", async function () {
      const { _applyFluxDamage } = await import("../../../module/hooks/actor-lifecycle.mjs");
      const source = await createTempCharacter({ name: "Q-AL-FluxNone" });
      stubUserTargets([]);
      const warns = stubNotify("warn");
      await _applyFluxDamage(source, "bonfire");
      assert.equal(warns.length, 1, "no-targets warning");
    });

    // Fails if: unit actors stop mirroring engaged / disbanded onto token status effects.
    it("[DOC-ACTORLIFE-07] updating a unit's engaged / disbanded flags toggles the unit status effects", async function () {
      const unit = register(await Actor.create({ name: "Q-AL-Unit", type: "unit" }));
      await placeToken(unit, getTestScene());
      await unit.update({ "system.engaged": true });
      await waitFor(() => unit.statuses.has("unit-engaged"));
      assert.ok(unit.statuses.has("unit-engaged"), "engaged status on");
      await unit.update({ "system.engaged": false });
      await waitFor(() => !unit.statuses.has("unit-engaged"));
      await unit.update({ "system.disbanded": true });
      await waitFor(() => unit.statuses.has("unit-disbanded"));
      assert.ok(unit.statuses.has("unit-disbanded"), "disbanded status on");
    });
  });
}
