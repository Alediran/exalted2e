export function registerMassCombatJoinWar(context) {
  const { describe, it, assert } = context;

  describe("Join War from the Encounter panel", () => {
    // Fails if: adding a unit opens a Join War dialog again, or rolling initiative for a unit
    // stops rolling Join War from its commander and storing the result without a dialog.
    it("[MASS-JOINWAR-01] adding a unit opens no dialog; rolling initiative rolls Join War for it", async function () {
      this.timeout(20000);
      let commander, unit, combat;
      try {
        commander = await Actor.create({
          name: "JoinWar Commander", type: "character",
          system: { attributes: { wits: { value: 3 } }, abilities: { war: { value: 3 } } }
        });
        unit = await Actor.create({
          name: "JoinWar Test Unit", type: "unit",
          system: { magnitude: { value: 1, max: 3 }, drill: 1, endurance: 2, morale: 3, commanderActorId: commander.id }
        });
        combat = await Combat.create({ scene: null, flags: { exalted2e: { combatType: "mass" } } });

        const dialogsBefore = foundry.applications.instances.size;
        const [combatant] = await combat.createEmbeddedDocuments("Combatant", [{ actorId: unit.id, hidden: false }]);
        await new Promise(r => setTimeout(r, 300));
        assert.strictEqual(foundry.applications.instances.size, dialogsBefore, "adding a unit must not open a dialog");

        await combat.rollInitiative(combatant.id);
        const stored = game.combats.get(combat.id).combatants.get(combatant.id)
          .getFlag("exalted2e", "joinBattleSuccesses");
        assert.isNumber(stored, "Join War successes are stored on the unit combatant");
      } finally {
        await combat?.delete();
        await unit?.delete();
        await commander?.delete();
      }
    });
  });
}
