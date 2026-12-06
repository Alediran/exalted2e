import { assertTestWorld }            from "../_helpers/world.mjs";
import { sweep, register }            from "../_helpers/cleanup.mjs";
import { createTempCharacter }        from "../_helpers/actors.mjs";
import { createTempWeapon }           from "../_helpers/weapons.mjs";
import { startTempCombat }            from "../_helpers/combat.mjs";
import { stubNotify }                 from "../_helpers/stubs.mjs";
import { stubRollSuccesses, stubUserTargets } from "../_helpers/rolls.mjs";
import { newMessagesSince }           from "../_helpers/mass-combat.mjs";
import { waitFor, deleteNewMessages } from "../_helpers/wait.mjs";
import { rollMassCombatAttack, rollHeroAttacksUnit } from "../../../module/rolls/mass-combat-roll.mjs";
import { rollDisengage, rollSplitUnit } from "../../../module/rolls/unit-action-roll.mjs";

async function unit(name, system = {}) {
  return register(await Actor.create({ name, type: "unit", system }));
}

/** Make `combat` the game's active combat (the first active combat wins). */
async function activate(combat) {
  if (!combat.active) await combat.activate();
  await waitFor(() => game.combat?.id === combat.id);
}

export function registerMassRollBranches(context) {
  const { describe, it, before, beforeEach, afterEach, assert } = context;

  describe("mass combat / unit action roll branches", function () {
    let beforeIds;
    before(assertTestWorld);
    beforeEach(() => { beforeIds = new Set(game.messages.map(m => m.id)); });
    afterEach(async () => { await sweep(); await deleteNewMessages(beforeIds); });

    // Fails if: rollMassCombatAttack stops warning (and stopping) when nothing is targeted and no explicit target is given.
    it("[MASS-ROLLBRANCH-01] unit attack with no target warns and posts nothing", async function () {
      const attacker = await unit("Q-RB-NoTarget", { magnitude: { value: 3, max: 3 }, drill: 1 });
      stubUserTargets([]);
      const warns = stubNotify("warn");
      const result = await rollMassCombatAttack(attacker);
      assert.equal(result, undefined, "returns without a result");
      assert.equal(warns.length, 1, "no-target warning");
      assert.equal(newMessagesSince(beforeIds).length, 0, "no card posted");
    });

    // Fails if: a missed unit-vs-unit attack stops leaving the defender's magnitude untouched on the card.
    it("[MASS-ROLLBRANCH-02] unit attack that misses a unit keeps the defender's magnitude", async function () {
      const attacker = await unit("Q-RB-MissAtk", {
        magnitude: { value: 3, max: 3 }, drill: 1, endurance: 2, closeCombatRating: 0, might: 0
      });
      const defender = await unit("Q-RB-MissDef", { magnitude: { value: 3, max: 3 }, drill: 10 });
      stubRollSuccesses([0]);
      await rollMassCombatAttack(attacker, { explicitTargetActor: defender });
      const card = newMessagesSince(beforeIds).find(m => m.flags?.exalted2e?.massCombatAttack);
      const f = card.flags.exalted2e.massCombatAttack;
      assert.equal(f.hit, false, "0 successes cannot beat Drill 10");
      assert.equal(f.magAfterRout, f.magBefore, "defender magnitude unchanged");
      assert.equal(f.netDamage, 0);
      assert.equal(defender.system.magnitude.value, 3);
    });

    // Fails if: a missed unit-vs-hero attack stops reporting 0 magnitude on the card (heroes have no magnitude).
    it("[MASS-ROLLBRANCH-03] unit attack that misses a hero: heroDefender card, no damage", async function () {
      const attacker = await unit("Q-RB-MissHeroAtk", {
        magnitude: { value: 1, max: 3 }, drill: 0, endurance: 2, closeCombatRating: 0, might: 0
      });
      const hero = await createTempCharacter({ name: "Q-RB-Hero", dex: 5, abilities: { melee: 5 } });
      stubRollSuccesses([0]);
      await rollMassCombatAttack(attacker, { explicitTargetActor: hero });
      const f = newMessagesSince(beforeIds).find(m => m.flags?.exalted2e?.massCombatAttack).flags.exalted2e.massCombatAttack;
      assert.equal(f.heroDefender, true);
      assert.equal(f.hit, false, "0 successes miss a high-DV hero");
      assert.equal(f.magAfterRout, 0);
      assert.equal(f.netDamage, 0);
      assert.equal(hero.system.health.lethal, 0, "hero unharmed");
    });

    // Fails if: a hero's hit that costs the unit magnitude stops rolling the rout check, hesitating the unit, or writing health/magnitude back.
    it("[MASS-ROLLBRANCH-04] hero hit that breaks the unit's health track rolls rout, hesitates and updates the unit", async function () {
      const hero = await createTempCharacter({ name: "Q-RB-Slayer", str: 3, dex: 3 });
      const weapon = await createTempWeapon(hero, { name: "Q-RB-Sword" });
      const target = await unit("Q-RB-Routed", {
        magnitude: { value: 5, max: 5 }, health: { value: 7, max: 7 },
        drill: 1, armor: 0, endurance: 2, morale: 3
      });
      const magBefore = target.system.magnitude.value;
      stubRollSuccesses([30, 10, 0]); // attack, damage, rout
      await rollHeroAttacksUnit(hero, target, weapon, { ranged: false });
      const f = newMessagesSince(beforeIds).find(m => m.flags?.exalted2e?.massCombatAttack).flags.exalted2e.massCombatAttack;
      assert.equal(f.heroAttacker, true);
      assert.equal(f.hit, true, "30 successes beat the unit's DV");
      assert.equal(f.netDamage, 10, "10 damage successes, armor 0");
      assert.equal(f.magBefore, magBefore);
      assert.ok(f.magAfterRout < magBefore, "unit lost magnitude to damage and the failed rout");
      await waitFor(() => target.statuses.has("unit-hesitating"));
      assert.ok(target.statuses.has("unit-hesitating"), "failed rout hesitates the unit");
      assert.equal(target.system.health.value, f.healthAfter, "health written back");
      assert.equal(target.system.magnitude.value, f.magAfterRout, "magnitude written back");
    });

    // Fails if: a successful rollDisengage stops clearing "engaged" on both units, or a failed one starts clearing it.
    it("[MASS-ROLLBRANCH-05] rollDisengage: success disengages both units, failure leaves them engaged", async function () {
      const mover  = await unit("Q-RB-Mover",  { magnitude: { value: 3, max: 3 }, drill: 2, engaged: true });
      const target = await unit("Q-RB-Anchor", { magnitude: { value: 3, max: 3 }, drill: 1, engaged: true });
      stubUserTargets([target]);
      stubRollSuccesses([0, 30]);
      const failed = await rollDisengage(mover);
      assert.equal(failed.difficulty, 4, "target Drill 1 + 3");
      assert.equal(failed.success, false);
      assert.equal(mover.system.engaged, true, "still engaged after a failure");
      const ok = await rollDisengage(mover);
      assert.equal(ok.success, true, "30 successes beat difficulty 4");
      await waitFor(() => mover.system.engaged === false && target.system.engaged === false);
      assert.equal(mover.system.engaged, false);
      assert.equal(target.system.engaged, false);
    });

    // Fails if: rollDisengage stops warning when no unit is targeted.
    it("[MASS-ROLLBRANCH-06] rollDisengage with no target warns and returns", async function () {
      const mover = await unit("Q-RB-NoDisengage", { drill: 2, engaged: true });
      stubUserTargets([]);
      const warns = stubNotify("warn");
      assert.equal(await rollDisengage(mover), undefined);
      assert.equal(warns.length, 1);
      assert.equal(mover.system.engaged, true);
    });

    // Fails if: a failed split stops hesitating the unit (combatant flag and status).
    it("[MASS-ROLLBRANCH-07] failed split hesitates the unit", async function () {
      const parent = await unit("Q-RB-SplitFail", { magnitude: { value: 4, max: 4 }, drill: 0, morale: 3 });
      const live = await startTempCombat([parent], { rollJoinBattle: false });
      await activate(live);
      const combatant = live.combatants.find(c => c.actorId === parent.id);
      stubRollSuccesses([0]);
      const state = await rollSplitUnit(parent, { newUnitMagnitude: 2 });
      assert.equal(state.success, false);
      await waitFor(() => game.combat.combatants.get(combatant.id)?.flags?.exalted2e?.hesitating === true);
      assert.ok(parent.statuses.has("unit-hesitating"), "unit-hesitating status applied");
      assert.equal(parent.system.magnitude.value, 4, "parent magnitude unchanged");
    });

    // Fails if: splitting off the whole magnitude stops disbanding the parent and removing it from the combat.
    it("[MASS-ROLLBRANCH-08] splitting off all magnitude disbands the parent and removes it from the combat", async function () {
      const parent = await unit("Q-RB-SplitAll", { magnitude: { value: 3, max: 3 }, drill: 0, morale: 3 });
      const live = await startTempCombat([parent], { rollJoinBattle: false });
      await activate(live);
      stubRollSuccesses([30]);
      const state = await rollSplitUnit(parent, { newUnitMagnitude: 3 });
      const child = game.actors.find(a => a.name === `${parent.name} (Split)`);
      if (child) register(child);
      assert.equal(state.success, true);
      assert.ok(child, "split unit created");
      await waitFor(() => !live.combatants.some(c => c.actorId === parent.id));
      assert.equal(parent.system.disbanded, true, "parent disbanded");
      assert.equal(parent.system.magnitude.value, 0);
      assert.notOk(live.combatants.some(c => c.actorId === parent.id), "parent removed from the combat");
    });
  });
}
