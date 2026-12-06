import { assertTestWorld, getTestScene } from "../_helpers/world.mjs";
import { sweep, register }              from "../_helpers/cleanup.mjs";
import { placeToken }                   from "../_helpers/scenes.mjs";
import { startTempCombat }              from "../_helpers/combat.mjs";

/**
 * Create a character actor with explicit attribute and ability values.
 * Useful for Ride-cap tests where we need known DV inputs.
 */
async function createMountedActor(name, {
  dex = 4, dodge = 4, melee = 4, ride = 2
} = {}) {
  const actor = await Actor.create({
    name,
    type: "character",
    system: {
      attributes: {
        dexterity:    { value: dex },
        strength:     { value: 2 },
        stamina:      { value: 2 },
        charisma:     { value: 2 },
        manipulation: { value: 2 },
        appearance:   { value: 2 },
        perception:   { value: 2 },
        intelligence: { value: 2 },
        wits:         { value: 2 }
      },
      abilities: {
        dodge:  { value: dodge },
        melee:  { value: melee },
        ride:   { value: ride },
      }
    }
  });
  register(actor);
  // Poll for unarmed weapon seed.
  const deadline = Date.now() + 5000;
  while (!actor.items.some(i => i.type === "weapon" && i.getFlag("exalted2e", "unarmed"))) {
    if (Date.now() > deadline) break;
    await new Promise(r => setTimeout(r, 50));
  }
  return actor;
}

/** Stamp the mountedOn flag on the ACTOR. Production stores mountedOn
 *  actor-scoped (see exalted2e.mjs and the currentDodgeDV / currentParryDV
 *  getters, which read `actor.flags.exalted2e.mountedOn`). The combatant is
 *  still asserted so in-combat scenarios stay realistic. */
async function mountActor(combat, actor, vehicleActorId = "fake-vehicle-id") {
  const combatant = combat.combatants.find(c => c.actorId === actor.id);
  if (!combatant) throw new Error(`mountActor: actor ${actor.name} has no combatant`);
  await actor.setFlag("exalted2e", "mountedOn", { vehicleActorId });
  return combatant;
}

/** Remove the mountedOn flag from the ACTOR. */
async function dismountActor(combat, actor) {
  await actor.unsetFlag("exalted2e", "mountedOn");
}

export function registerMounted(context) {
  const { describe, it, before, afterEach, assert } = context;

  describe("Mounted combat — Ride cap on DVs", function () {
    before(assertTestWorld);
    afterEach(sweep);

    // M-1: Dodge DV is capped at Ride when mounted.
    // Dex 4, Dodge 4 → dodgeDV = floor((4+4)/2) = 4 uncapped.
    // Ride 2 cap → floor((4 + min(4,2)) / 2) = floor(6/2) = 3.
    it("[COMBAT-MOUNTED-01] currentDodgeDV is capped by Ride when mountedOn flag is set",
      async function () {
        this.timeout(15000);
        const actor = await createMountedActor("Mounted-DV-1", { dex: 4, dodge: 4, ride: 2 });
        const sc    = getTestScene();
        await placeToken(actor, sc, { x: 0, y: 0 });
        const combat = await startTempCombat([actor]);

        const dvBeforeMount = actor.currentDodgeDV;
        await mountActor(combat, actor);
        const dvMounted = actor.currentDodgeDV;

        assert.isAbove(dvBeforeMount, dvMounted,
          "mounting should reduce Dodge DV when Ride < Dodge");
        assert.equal(dvMounted, 3,
          "Dex 4 + min(Dodge 4, Ride 2) = 6, floor(6/2) = 3");
      }
    );

    // M-2: Dodge DV returns to normal after dismounting.
    it("[COMBAT-MOUNTED-02] currentDodgeDV returns to normal after dismounting",
      async function () {
        this.timeout(15000);
        const actor = await createMountedActor("Mounted-DV-2", { dex: 4, dodge: 4, ride: 2 });
        const sc    = getTestScene();
        await placeToken(actor, sc, { x: 0, y: 0 });
        const combat = await startTempCombat([actor]);

        const dvNormal = actor.currentDodgeDV;

        await mountActor(combat, actor);
        assert.notEqual(actor.currentDodgeDV, dvNormal, "DV changes when mounted");

        await dismountActor(combat, actor);
        assert.equal(actor.currentDodgeDV, dvNormal, "DV restored after dismounting");
      }
    );

    // M-3: When Ride >= Dodge the cap is a no-op.
    it("[COMBAT-MOUNTED-03] Ride cap is a no-op when Ride >= Dodge",
      async function () {
        this.timeout(15000);
        // Dex 4, Dodge 2, Ride 4 — Ride is higher than Dodge, cap does not fire.
        const actor = await createMountedActor("Mounted-DV-3", { dex: 4, dodge: 2, ride: 4 });
        const sc    = getTestScene();
        await placeToken(actor, sc, { x: 0, y: 0 });
        const combat = await startTempCombat([actor]);

        const dvNormal = actor.currentDodgeDV;
        await mountActor(combat, actor);
        assert.equal(actor.currentDodgeDV, dvNormal,
          "DV unchanged when Ride >= Dodge");
      }
    );

    // M-4: The Ride cap depends only on the mountedOn flag, not on a running combat.
    // Fails if: currentDodgeDV starts requiring a combat (or a combatant) before it applies the Ride cap.
    it("[COMBAT-MOUNTED-04] currentDodgeDV is capped by Ride while mounted, even with no active combat",
      async function () {
        this.timeout(15000);
        // Dex 4, Dodge 4, Ride 2: the cap is floor((4 + min(4, 2)) / 2) = 3, below the uncapped 4.
        const actor  = await createMountedActor("Mounted-DV-4", { dex: 4, dodge: 4, ride: 2 });
        assert.notOk(
          game.combat?.combatants?.some(c => c.actorId === actor.id),
          "precondition: the actor is not in any combat"
        );
        const dvFull = actor.currentDodgeDV;
        assert.equal(dvFull, 4, "precondition: uncapped Dodge DV is 4 (Dex 4, Dodge 4)");

        await actor.setFlag("exalted2e", "mountedOn", { vehicleActorId: "fake-vehicle-id" });
        assert.equal(actor.currentDodgeDV, 3, "Ride 2 caps Dodge DV at 3 even with no combat");
      }
    );

    // M-5: currentParryDV is capped by a low Ride value.
    // Use Ride=1 to guarantee a visible gap regardless of the unarmed weapon defense modes:
    //   rideCap = floor((Dex + min(Melee, Ride=1) + weaponDef) / 2)
    //           ≤ floor((4 + 1 + 0) / 2) = 2
    // which is always below s.parryDV for a character with Dex 4, Melee 4.
    it("[COMBAT-MOUNTED-05] currentParryDV is capped when Ride is very low (Ride=1)",
      async function () {
        this.timeout(15000);
        const actor = await createMountedActor("Mounted-ParryDV", { dex: 4, melee: 4, ride: 1 });
        const sc    = getTestScene();
        await placeToken(actor, sc, { x: 0, y: 0 });
        const combat = await startTempCombat([actor]);

        const dvNormal  = actor.currentParryDV;
        await mountActor(combat, actor);
        const dvMounted = actor.currentParryDV;

        assert.isBelow(dvMounted, dvNormal,
          `Parry DV (${dvMounted}) should be lower than uncapped (${dvNormal}) with Ride 1`);
      }
    );
  });
}
