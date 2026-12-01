import { register, sweep }       from "../_helpers/cleanup.mjs";
import { assertTestWorld, getTestScene } from "../_helpers/world.mjs";
import { createTempCharacter }     from "../_helpers/actors.mjs";
import { HazardDamageBehaviorType } from "../../../module/data/region-behaviors/hazard-damage.mjs";

// The behavior types `hazardDamage` / `terrainModifier` are registered in
// system.json (documentTypes.RegionBehavior) + CONFIG.RegionBehavior.dataModels,
// so they can be created normally. Behaviors are embedded in the Region's
// `behaviors` array (seeded in preCreateRegion, module/exalted2e.mjs; read back via
// [...region.behaviors] in module/helpers/terrain.mjs). These create-based tests
// also guard that registration — they fail if the documentTypes entry is dropped.

export function registerRegionBehaviors(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Region behaviors (hazard/terrain)", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    async function makeRegionWithBehavior(name, behaviorData) {
      const scene = getTestScene();
      const [region] = await scene.createEmbeddedDocuments("Region", [{
        name,
        behaviors: [behaviorData],
      }]);
      register(region);   // sweep cascades to embedded behaviors
      const beh = [...region.behaviors].find(b => b.type === behaviorData.type);
      return { region, beh };
    }

    // ── [RB-1] TerrainModifier schema defaults ───────────────────────────────

    it("[MASS-REGION-01] terrainModifier behavior has correct schema defaults", async () => {
      const { beh } = await makeRegionWithBehavior("Q-TerrainModifier-Region", {
        name: "Q-TerrainModifier",
        type: "terrainModifier",
        system: {},
      });
      assert.ok(beh, "terrainModifier behavior was created on the region");
      assert.equal(beh.system.terrainType,   "elevation", "terrainType default is 'elevation'");
      assert.equal(beh.system.accuracyBonus, 0,           "accuracyBonus default is 0");
      assert.equal(beh.system.dvBonus,       0,           "dvBonus default is 0");
      assert.equal(beh.system.soakBonus,     0,           "soakBonus default is 0");
      assert.equal(beh.system.label,         "",          "label default is ''");
    });

    // ── [RB-2] hazardDamage apply path posts a chat card ────────────────────
    // Test split: the three-way immune/resist/apply branch decision and the pool
    // floor are unit-tested in tests/data/region-behaviors/hazard-math.test.mjs
    // (pure, exhaustive). This in-Foundry smoke exercises the "apply" path wiring —
    // that the turn-start handler rolls against a real actor and posts a card.

    it("[MASS-REGION-02] hazardDamage apply path rolls against an actor and posts a chat card", async () => {
      // createTempCharacter defaults to playerOwner: false, so hazardAction
      // returns "apply" when resistDifficulty === 0 (no player-owner resist path).
      const actor = await createTempCharacter({ name: "Q-HazardDamage-Actor" });

      const { beh } = await makeRegionWithBehavior("Q-HazardDamage-Region", {
        name: "Q-HazardDamage",
        type: "hazardDamage",
        system: {
          damagePool:       "3",
          traumaType:       "bashing",
          resistDifficulty: 0,
          damageOnEntry:    false,
          isSupernatural:   false,
        },
      });
      assert.ok(beh, "hazardDamage behavior was created on the region");

      assert.isFunction(HazardDamageBehaviorType.events[CONST.REGION_EVENTS.TOKEN_TURN_START],
        "TOKEN_TURN_START handler is registered");

      // Dispatch the way Foundry does (RegionBehavior#_handleRegionEvent calls the
      // static handler with the system model as `this`). Calling the handler with
      // the document hid the this.system bug.
      assert.isFunction(beh._handleRegionEvent, "RegionBehavior#_handleRegionEvent exists");
      const before = game.messages.size;
      await beh._handleRegionEvent({
        name: CONST.REGION_EVENTS.TOKEN_TURN_START,
        data: { token: { actor } },   // the handler reads only token.actor
        user: game.user,
      });
      assert.ok(game.messages.size > before, "a chat card was posted after hazard-damage apply");
    });

    // ── [RB-3] hazardDamage resist path names the region ─────────────────────
    it("[MASS-REGION-03] hazardDamage resist path posts a resistance card that names the region", async () => {
      // A player-owned actor with resistDifficulty > 0 takes the "resist" branch.
      const actor = await createTempCharacter({ name: "Q-HazardResist-Actor", playerOwner: true });
      const { region, beh } = await makeRegionWithBehavior("Q-HazardResist-Region", {
        name: "Q-HazardResist",
        type: "hazardDamage",
        system: { damagePool: "3", traumaType: "lethal", resistDifficulty: 2,
                  damageOnEntry: false, isSupernatural: false },
      });
      const before = game.messages.size;
      await beh._handleRegionEvent({
        name: CONST.REGION_EVENTS.TOKEN_TURN_START,
        data: { token: { actor } },
        user: game.user,
      });
      assert.equal(game.messages.size, before + 1, "one resistance card posted");
      const msg = game.messages.contents.at(-1);
      assert.include(msg.content, "Q-HazardResist-Region", "hazard name is the region name, not the scene");
      assert.include(msg.content, `data-behavior-id="${beh.id}"`);
      assert.include(msg.content, `data-region-id="${region.id}"`);
    });

  });
}
