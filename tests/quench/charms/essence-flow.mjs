import { cleanupOnAfter, sweep }  from "../_helpers/cleanup.mjs";
import { assertTestWorld }         from "../_helpers/world.mjs";
import { createTempCharacter }     from "../_helpers/actors.mjs";
import { createTempCharm }         from "../_helpers/charms.mjs";

// ── Essence Flow ──────────────────────────────────────────────────────────────

export function registerEssenceFlow(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Essence Flow — dialog cap detection", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    it("[CHARM-ESSFLOW-01] essenceFlowActive: true passed to RollDialog when actor owns Essence Flow charm", async () => {
      const actor = await createTempCharacter({ name: "Q-EssenceFlow-Yes", wit: 3, intel: 2 });
      await actor.update({
        "system.exaltType": "solar",
        "system.abilities.occult.value": 3,
        "system.essence.value": 2,
      });
      await createTempCharm(actor, {
        name:        "Occult Essence Flow",
        ability:     "occult",
        essenceFlow: true,
        essence:     1,
        minAbility:  1,
      });

      const { RollDialog } = await import("../../../module/rolls/roll-dialog.mjs");
      let capturedOptions = null;
      const orig = RollDialog.prompt;
      cleanupOnAfter(() => { RollDialog.prompt = orig; });
      RollDialog.prompt = async (opts) => {
        capturedOptions = opts;
        // Minimal valid result so rollAttributeAbility can complete
        return {
          pool: 5, stunt: 1, firstExcDice: 0, secondExcSucc: 0,
          useThirdExc: false, moteCost: 0, moteType: "peripheral",
          advancesMotivation: false, rewardKind: "motes",
          attribute: "wits", specialty: null,
          virtueChannelMode: "none", virtueChannel: null
        };
      };

      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      await ExaltedRoll.rollAttributeAbility(actor, "wits", "occult");

      assert.ok(capturedOptions !== null, "RollDialog.prompt was called");
      assert.strictEqual(capturedOptions.essenceFlowActive, true,
        "essenceFlowActive should be true for actor with Essence Flow charm");
    });

    it("[CHARM-ESSFLOW-02] essenceFlowActive: false when no Essence Flow charm for the ability", async () => {
      const actor = await createTempCharacter({ name: "Q-EssenceFlow-No", wit: 3, intel: 2 });
      await actor.update({
        "system.exaltType": "solar",
        "system.abilities.occult.value": 3,
      });
      // Charm exists but for a DIFFERENT ability
      await createTempCharm(actor, {
        name:        "Melee Essence Flow",
        ability:     "melee",
        essenceFlow: true,
        essence:     1,
        minAbility:  1,
      });

      const { RollDialog } = await import("../../../module/rolls/roll-dialog.mjs");
      let capturedOptions = null;
      const orig = RollDialog.prompt;
      cleanupOnAfter(() => { RollDialog.prompt = orig; });
      RollDialog.prompt = async (opts) => {
        capturedOptions = opts;
        return {
          pool: 5, stunt: 0, firstExcDice: 0, secondExcSucc: 0,
          useThirdExc: false, moteCost: 0, moteType: "peripheral",
          advancesMotivation: false, rewardKind: "motes",
          attribute: "wits", specialty: null,
          virtueChannelMode: "none", virtueChannel: null
        };
      };

      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      await ExaltedRoll.rollAttributeAbility(actor, "wits", "occult");

      assert.strictEqual(capturedOptions?.essenceFlowActive, false,
        "essenceFlowActive should be false — charm is for melee, not occult");
    });

    it("[CHARM-ESSFLOW-03] Essence Flow does not activate for attr-based exalt types (Lunar/Alchemical)", async () => {
      const actor = await createTempCharacter({ name: "Q-EssenceFlow-Lunar", dex: 4 });
      await actor.update({
        "system.exaltType": "lunar",
        "system.abilities.occult.value": 3,
      });
      await createTempCharm(actor, {
        name:        "Occult Essence Flow",
        ability:     "occult",
        essenceFlow: true,
        essence:     1,
        minAbility:  1,
      });

      const { RollDialog } = await import("../../../module/rolls/roll-dialog.mjs");
      let capturedOptions = null;
      const orig = RollDialog.prompt;
      cleanupOnAfter(() => { RollDialog.prompt = orig; });
      RollDialog.prompt = async (opts) => {
        capturedOptions = opts;
        return {
          pool: 4, stunt: 0, firstExcDice: 0, secondExcSucc: 0,
          useThirdExc: false, moteCost: 0, moteType: "peripheral",
          advancesMotivation: false, rewardKind: "motes",
          attribute: "dexterity", specialty: null,
          virtueChannelMode: "none", virtueChannel: null
        };
      };

      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      await ExaltedRoll.rollAttributeAbility(actor, "dexterity", "occult");

      assert.strictEqual(capturedOptions?.essenceFlowActive, false,
        "essenceFlowActive should be false for attr-based (Lunar) exalt");
    });
  });
}
