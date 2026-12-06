import { cleanupOnAfter, sweep } from "../_helpers/cleanup.mjs";
import { assertTestWorld } from "../_helpers/world.mjs";
import { createTempCharacter } from "../_helpers/actors.mjs";
import { waitFor } from "../_helpers/wait.mjs";

/**
 * Poll until predicate truthy or timeoutMs elapses. Returns the predicate's
 * value (so callers can capture matched values). Throws on timeout.
 */
/**
 * Stub `ui.notifications.info` to capture calls. Returns the call-collection
 * array; restores the original via cleanupOnAfter.
 */
function stubInfo() {
  const calls = [];
  const orig = ui.notifications.info;
  ui.notifications.info = (...args) => { calls.push(args); };
  cleanupOnAfter(() => { ui.notifications.info = orig; });
  return calls;
}

/**
 * Drop the "Creature of Darkness" wrapper from the effects pack onto the
 * given actor. Returns the wrapper document fetched from the pack (so tests
 * can read its embedded effect data for comparison).
 */
async function extractWrapper(actor) {
  // Same shape the seeder ships (module/setup/seeders.mjs _seedEffectsCompendium), built inline
  // so the preCreateItem hook is driven without depending on the dev-only effects pack.
  const wrapper = {
    name:  game.i18n.localize("EX2E.CreatureOfDarkness"),
    type:  "meritflaw",
    flags: { exalted2e: { effectWrapper: true } },
    system: { meritFlawType: "merit", description: "" },
    effects: [{
      name:     game.i18n.localize("EX2E.CreatureOfDarkness"),
      img:      "icons/svg/skull.svg",
      duration: {},
      flags:    { exalted2e: { creatureOfDarkness: true, gmOnlyRemoval: true } },
      transfer: true,
      disabled: false
    }]
  };
  await actor.createEmbeddedDocuments("Item", [wrapper]);
  return wrapper;
}

export function registerEffectWrapper(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("effect wrapper — compendium", () => {
    before(function () {
      assertTestWorld();
      // The effects pack is built from src/packs and is dev-only; skip gracefully
      // when it is not present in the current Foundry installation.
      if (!game.packs.get("exalted2e.effects")) this.skip();
    });
    afterEach(async () => { await sweep(); });

    // Test 1: Pack contains the seeded entries
    it("[DATA-WRAPPER-01] contains every entry from _EFFECT_WRAPPER_SEEDS", async () => {
      const pack = game.packs.get("exalted2e.effects");
      assert.ok(pack, "exalted2e.effects pack exists");

      const index = await pack.getIndex();
      const indexedNames = new Set(index.map(e => e.name));

      const expectedNames = [
        game.i18n.localize("EX2E.CreatureOfDarkness")
      ];
      for (const name of expectedNames) {
        assert.ok(indexedNames.has(name),
          `pack contains seeded entry: ${name}`);
      }
    });
  });

  describe("effect wrapper — extraction hook", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    // Test 2: Wrapper extraction on drop
    // Fails if: preCreateItem stops extracting a wrapper-flagged item's embedded AEs onto the actor, stops cancelling the item create, or stops notifying.
    it("[DATA-WRAPPER-02] extracts the embedded AE onto the actor and cancels the item creation", async () => {
      const actor = await createTempCharacter({ name: "Q-Wrapper-Drop" });
      const infoCalls = stubInfo();

      await extractWrapper(actor);
      // Hook fires the AE creation fire-and-forget — poll for it.
      await waitFor(() => actor.effects.size === 1);

      // Item creation cancelled — actor.items has no Creature of Darkness entry
      const matchingItems = Array.from(actor.items).filter(i =>
        i.name === game.i18n.localize("EX2E.CreatureOfDarkness")
      );
      assert.equal(matchingItems.length, 0,
        "wrapper item was NOT created on actor");

      // AE landed on actor — exactly one effect
      assert.equal(actor.effects.size, 1,
        "exactly one ActiveEffect created on actor");

      // Notification was emitted
      assert.equal(infoCalls.length, 1,
        "ui.notifications.info called exactly once");
    });

    // Test 3: AE flag preservation
    // Fails if: the hook's AE clone drops or rewrites the embedded effect's exalted2e flags.
    it("[DATA-WRAPPER-03] preserves the seeded AE flags on the extracted effect", async () => {
      const actor = await createTempCharacter({ name: "Q-Wrapper-Flags" });
      stubInfo();

      await extractWrapper(actor);
      // Hook fires the AE creation fire-and-forget — poll for it.
      await waitFor(() => actor.effects.size === 1);

      const effect = actor.effects.contents[0];
      assert.ok(effect, "AE present on actor");
      assert.equal(effect.getFlag("exalted2e", "creatureOfDarkness"), true,
        "creatureOfDarkness flag preserved");
      assert.equal(effect.getFlag("exalted2e", "gmOnlyRemoval"), true,
        "gmOnlyRemoval flag preserved");
    });
  });
}
