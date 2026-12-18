import { assertTestWorld, getTestScene } from "../_helpers/world.mjs";
import { sweep, register }              from "../_helpers/cleanup.mjs";
import { createTempCharacter }          from "../_helpers/actors.mjs";

export function registerCombatType(context) {
  const { describe, it, before, afterEach, assert } = context;

  describe("Encounter type", function () {
    before(assertTestWorld);
    afterEach(sweep);

    async function makeCombat(type) {
      const combat = await Combat.create(
        { scene: getTestScene().id, flags: { exalted2e: { combatType: type } } });
      return register(combat);
    }
    async function makeUnit() {
      return register(await Actor.create({ name: "Q-Type-Unit", type: "unit" }));
    }

    // Fails if: a unit can be added to a physical encounter.
    it("[COMBAT-TYPE-01] a unit is not added to a physical combat", async function () {
      const combat = await makeCombat("physical");
      const unit = await makeUnit();
      await combat.createEmbeddedDocuments("Combatant", [{ actorId: unit.id }]);
      assert.equal(combat.combatants.size, 0, "unit must not join a physical combat");
    });

    // Fails if: a unit can be added to a social encounter.
    it("[COMBAT-TYPE-02] a unit is not added to a social combat", async function () {
      const combat = await makeCombat("social");
      const unit = await makeUnit();
      await combat.createEmbeddedDocuments("Combatant", [{ actorId: unit.id }]);
      assert.equal(combat.combatants.size, 0, "unit must not join a social combat");
    });

    // Fails if: characters stop joining physical encounters, or units cannot join mass ones.
    it("[COMBAT-TYPE-03] characters join any combat and units join a mass combat", async function () {
      const hero = await createTempCharacter({ name: "Q-Type-Hero" });
      const physical = await makeCombat("physical");
      await physical.createEmbeddedDocuments("Combatant", [{ actorId: hero.id }]);
      assert.equal(physical.combatants.size, 1, "hero joins a physical combat");
      const mass = await makeCombat("mass");
      const unit = await makeUnit();
      await mass.createEmbeddedDocuments("Combatant", [{ actorId: unit.id }]);
      assert.equal(mass.combatants.size, 1, "unit joins a mass combat");
    });
  });
}
