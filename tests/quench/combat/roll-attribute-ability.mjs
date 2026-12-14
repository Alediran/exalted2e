import { assertTestWorld }           from "../_helpers/world.mjs";
import { sweep, cleanupOnAfter }     from "../_helpers/cleanup.mjs";
import { createTempCharacter }       from "../_helpers/actors.mjs";
import { createTempCharm }           from "../_helpers/charms.mjs";
import { stubRollSuccesses }         from "../_helpers/rolls.mjs";
import { waitFor, deleteNewMessages } from "../_helpers/wait.mjs";

/** Minimal RollDialog result (see virtue/channeling.mjs). */
function rollResult(over = {}) {
  return {
    pool: 6, attribute: "wits", flavor: "branch roll", stunt: 0,
    advancesMotivation: false, rewardKind: "motes", moteCost: 0, moteType: "peripheral",
    specialty: null, firstExcDice: 0, secondExcSucc: 0, useThirdExc: false,
    virtueChannelMode: "none", virtueChannel: null, ...over
  };
}

/** Stub RollDialog.prompt; returns { options } holding the options production passed in. */
async function captureRollDialog(result) {
  const { RollDialog } = await import("../../../module/rolls/roll-dialog.mjs");
  const orig = RollDialog.prompt;
  cleanupOnAfter(() => { RollDialog.prompt = orig; });
  const captured = { options: null };
  RollDialog.prompt = async (opts) => { captured.options = opts; return result; };
  return captured;
}

async function roll(actor, attr, ability, options) {
  const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
  return ExaltedRoll.rollAttributeAbility(actor, attr, ability, options);
}

export function registerRollAttributeAbility(context) {
  const { describe, it, before, beforeEach, afterEach, assert } = context;

  describe("rollAttributeAbility and ExaltedRoll branches", function () {
    let beforeIds;
    before(assertTestWorld);
    beforeEach(() => { beforeIds = new Set(game.messages.map(m => m.id)); });
    afterEach(async () => { await sweep(); await deleteNewMessages(beforeIds); });

    // Fails if: Third Excellency stops evaluating a full-size pool (the failure-reroll branch breaks the dice array) or the result forgets it was used.
    it("[ATTACK-ROLLABILITY-01] Third Excellency reroll keeps the pool size and flags the result", async function () {
      const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
      const result = await new ExaltedRoll({ pool: 40, useThirdExcellency: true }).evaluate();
      assert.equal(result.dice.length, 40, "all 40 dice survive the reroll");
      assert.ok(result.dice.every(d => d >= 1 && d <= 10), "every face is a d10 face");
      assert.equal(result.usedThirdExcellency, true);
      assert.equal(result.pool, 40);
    });

    // Fails if: the mounted Ride cap stops applying to the ability value handed to the roll dialog.
    it("[ATTACK-ROLLABILITY-02] mounted: ability value passed to the dialog is capped at Ride", async function () {
      const actor = await createTempCharacter({ name: "Q-RA-Ride", dex: 3, abilities: { melee: 5, ride: 2 } });
      await actor.setFlag("exalted2e", "mountedOn", { vehicleActorId: "quench-mount" });
      const cap = await captureRollDialog(rollResult({ attribute: "dexterity" }));
      await roll(actor, "dexterity", "melee");
      assert.equal(cap.options.abilityValue, 2, "Melee 5 capped to Ride 2");
    });

    // Fails if: an Alchemical's Clarity band stops shaping the per-attribute pool penalties / mental bonus / Autochthon info sent to the dialog.
    it("[ATTACK-ROLLABILITY-03] Alchemical at Clarity 8: social penalty -3, mental bonus +1, attr-keyed Excellency maps", async function () {
      const actor = await createTempCharacter({ name: "Q-RA-Clarity", dex: 3, wit: 3 });
      await actor.update({ "system.exaltType": "alchemical", "system.essence.value": 3, "system.limit": 8 });
      assert.equal(actor.system.clarityModifiers.socialPenalty, 3, "precondition: Clarity band 8-9");
      const cap = await captureRollDialog(rollResult({ attribute: "wits" }));
      await roll(actor, "wits", "presence");
      const o = cap.options;
      assert.equal(o.poolPenaltyByAttr.dexterity, -3, "social ability: -3 on every attribute");
      assert.equal(o.poolPenaltyByAttr.wits, -2, "-3 social, +1 mental bonus on a mental attribute");
      assert.equal(o.pool, 3 + 0 - 2, "dialog pool = wits 3 + presence 0 - 2");
      assert.equal(o.clarityInfo?.autochthonBonus, 3);
      assert.equal(o.isAttrBased, true);
      assert.equal(o.firstExcMaxPerAttr.wits, 3, "attribute-keyed first Excellency max = Wits");
      assert.equal(o.secondExcMaxPerAttr.wits, 2, "second = ceil(3/2)");
    });

    // Fails if: Mortals stop losing every Excellency tier and the cap stops being 0.
    it("[ATTACK-ROLLABILITY-04] mortal: no Excellency tiers and caps of 0 even with Excellency charms", async function () {
      const actor = await createTempCharacter({ name: "Q-RA-Mortal", dex: 3, abilities: { melee: 3 } });
      await actor.update({ "system.exaltType": "mortal" });
      await createTempCharm(actor, { name: "Melee Excellency", ability: "melee", excellency: "first" });
      const cap = await captureRollDialog(rollResult({ attribute: "dexterity" }));
      await roll(actor, "dexterity", "melee");
      assert.deepEqual(cap.options.excellency, { first: false, second: false, third: false });
      assert.equal(cap.options.firstExcMax, 0);
      assert.equal(cap.options.secondExcMax, 0);
    });

    // Fails if: Terrestrial caps stop being Ability + the selected specialty value.
    it("[ATTACK-ROLLABILITY-05] terrestrial: first Excellency cap = Ability + specialty, second = half", async function () {
      const actor = await createTempCharacter({ name: "Q-RA-Terr", dex: 3, abilities: { melee: 3 } });
      await actor.update({
        "system.exaltType": "terrestrial",
        "system.abilities.melee.specialties": [{ name: "Swords", value: 1 }]
      });
      const cap = await captureRollDialog(rollResult({ attribute: "dexterity" }));
      await roll(actor, "dexterity", "melee");
      assert.equal(cap.options.firstExcMax, 4, "3 + specialty 1");
      assert.equal(cap.options.secondExcMax, 2);
    });

    // Fails if: Sidereal rolls stop opening the dialog with numeric Excellency caps.
    // Fails if: the Sidereal Excellency cap stops being the Essence rating (it once fell through into the Terrestrial ability-based cap).
    it("[ATTACK-ROLLABILITY-06] sidereal: Excellency caps come from Essence", async function () {
      const actor = await createTempCharacter({ name: "Q-RA-Sid", dex: 3, abilities: { melee: 3 } });
      await actor.update({ "system.exaltType": "sidereal", "system.essence.value": 4 });
      const cap = await captureRollDialog(rollResult({ attribute: "dexterity" }));
      await roll(actor, "dexterity", "melee");
      assert.equal(cap.options.firstExcMax, 4, "first Excellency cap = Essence 4, not Melee 3");
      assert.equal(cap.options.secondExcMax, 2, "second Excellency cap = half of Essence");
    });

    // Fails if: a Social-ability roll stops multiplying the success count by the highest socialSuccessMultiplier.
    it("[ATTACK-ROLLABILITY-07] socialSuccessMultiplier charm doubles the successes of a Presence roll", async function () {
      const actor = await createTempCharacter({ name: "Q-RA-Mult", cha: 3, abilities: { presence: 2 } });
      await createTempCharm(actor, {
        name: "Doubling Voice", charmType: "permanent", duration: "permanent", socialSuccessMultiplier: 2
      });
      stubRollSuccesses([3]);
      await captureRollDialog(rollResult({ attribute: "charisma", pool: 5 }));
      const result = await roll(actor, "charisma", "presence");
      assert.equal(result.successes, 6, "3 dice successes x 2");
    });

    // Fails if: the clockwork auto-success conversion stops turning the whole pool into automatic successes.
    it("[ATTACK-ROLLABILITY-08] clockworkAutoSuccessConversion: the pool becomes automatic successes", async function () {
      const actor = await createTempCharacter({ name: "Q-RA-Clock", dex: 3, abilities: { athletics: 2 } });
      await createTempCharm(actor, {
        name: "Clockwork Heart", charmType: "permanent", duration: "permanent", clockworkAutoSuccessConversion: true
      });
      const { calls } = stubRollSuccesses([0]);
      await captureRollDialog(rollResult({ attribute: "dexterity", pool: 6 }));
      const result = await roll(actor, "dexterity", "athletics");
      assert.equal(result.successes, 6, "6 dice converted to 6 automatic successes");
      assert.equal(calls[0].pool, 1, "the real roll shrinks to the 1-die minimum");
    });

    // Fails if: abilityDiceBonus stops adding the formula's dice to the rolled pool.
    it("[ATTACK-ROLLABILITY-09] abilityDiceBonus charm adds its dice to the rolled pool", async function () {
      const actor = await createTempCharacter({ name: "Q-RA-Bonus", cha: 3, abilities: { presence: 2 } });
      await createTempCharm(actor, {
        name: "Courtesan Form", charmType: "permanent", duration: "permanent",
        abilityDiceBonus: [{ ability: "presence", formula: "3" }]
      });
      const { calls } = stubRollSuccesses([2]);
      await captureRollDialog(rollResult({ attribute: "charisma", pool: 5 }));
      await roll(actor, "charisma", "presence");
      assert.equal(calls[0].pool, 8, "dialog pool 5 + 3 bonus dice");
    });

    // Fails if: spending Willpower to resist a Compel stops costing WP, or the resisted Compel effect stops being removed.
    it("[ATTACK-ROLLABILITY-10] resisting a Compel effect spends WP and removes only the Compel effect", async function () {
      const actor = await createTempCharacter({ name: "Q-RA-Resist", wit: 3 });
      await actor.update({ "system.willpower.value": 5, "system.willpower.max": 5 });
      const created = await actor.createEmbeddedDocuments("ActiveEffect", [
        { name: "Compel", transfer: false, flags: { exalted2e: { keyword: "Compel" } } },
        { name: "Servitude", transfer: false, flags: { exalted2e: { keyword: "Servitude", gmOnlyRemoval: true } } }
      ]);
      // createEmbeddedDocuments does not return the documents in input order: look them up by name.
      const compel    = created.find(e => e.name === "Compel");
      const servitude = created.find(e => e.name === "Servitude");
      await captureRollDialog(rollResult({
        attribute: "wits", wpToResist: 1, resistedEffectIds: [compel.id, servitude.id]
      }));
      await roll(actor, "wits", "awareness");
      assert.equal(actor.system.willpower.value, 4, "1 WP spent to resist");
      try {
        await waitFor(() => !actor.effects.get(compel.id));
      } catch (err) {
        assert.fail(`the resisted Compel effect was not removed; effects now: ${JSON.stringify(actor.effects.map(e => ({ name: e.name, id: e.id, keyword: e.flags?.exalted2e?.keyword })))}, compel.id=${compel.id}`);
      }
      assert.ok(actor.effects.get(servitude.id), "Servitude is GM-lifted, not deleted by the player's resist");
    });

    // Fails if: callers that pass abilityChoice stop getting the Ability list and the per-ability data, or locked callers start getting a dropdown.
    it("[ATTACK-ROLLABILITY-11] abilityChoice sends the dropdown data; without it the dialog stays locked", async function () {
      const actor = await createTempCharacter({ name: "Q-RA-Choice", dex: 3, abilities: { melee: 5, ride: 2, archery: 1 } });
      const open = await captureRollDialog(rollResult({ attribute: "dexterity" }));
      await roll(actor, "dexterity", "melee", { abilityChoice: true });
      const values = open.options.abilityChoices.map(c => c.value);
      assert.ok(values.includes("melee") && values.includes("archery") && values.includes("ride"), "plain abilities listed");
      assert.ok(values.includes("craft:base") && !values.includes("craft"), "craft is split into base and variants");
      assert.equal(open.options.ability, "melee", "the passed ability is preselected");
      assert.equal(open.options.basisByAbility.archery.abilityValue, 1, "per-ability data is sent");
      assert.equal(open.options.basisByAbility.melee.abilityValue, 5);
      const locked = await captureRollDialog(rollResult({ attribute: "dexterity" }));
      await roll(actor, "dexterity", "melee");
      assert.notOk(locked.options.abilityChoices?.length, "no dropdown data for locked callers");
    });

    // Fails if: the mounted Ride cap is not reported to the dialog, so the user gets a short pool with no explanation.
    it("[ATTACK-ROLLABILITY-12] mounted: the Ride cap is reported for capped abilities, not for Ride itself", async function () {
      const actor = await createTempCharacter({ name: "Q-RA-RideNote", dex: 3, abilities: { melee: 5, ride: 2 } });
      await actor.setFlag("exalted2e", "mountedOn", { vehicleActorId: "quench-mount" });
      const cap = await captureRollDialog(rollResult({ attribute: "dexterity" }));
      await roll(actor, "dexterity", "melee", { abilityChoice: true });
      assert.equal(cap.options.rideCapped, true);
      assert.equal(cap.options.rideVal, 2);
      assert.equal(cap.options.abilityRaw, 5);
      assert.equal(cap.options.basisByAbility.melee.rideCapped, true);
      assert.equal(cap.options.basisByAbility.ride.rideCapped, false, "Ride itself is never capped");
    });

    // Fails if: switching the Ability in the real dialog stops updating the pool line, the hidden pool and the Ride notice.
    it("[ATTACK-ROLLABILITY-13] real dialog: switching Ability updates the pool and the Ride notice", async function () {
      const { RollDialog } = await import("../../../module/rolls/roll-dialog.mjs");
      const actor = await createTempCharacter({ name: "Q-RA-Switch", dex: 3, abilities: { melee: 5, ride: 2, archery: 1 } });
      await actor.setFlag("exalted2e", "mountedOn", { vehicleActorId: "quench-mount" });
      const cap = await captureRollDialog(rollResult({ attribute: "dexterity" }));
      await roll(actor, "dexterity", "melee", { abilityChoice: true });
      const dialog = new RollDialog(cap.options, () => {});
      try {
        await dialog.render({ force: true });
        await waitFor(() => dialog.rendered && dialog.element?.querySelector("select[name=ability]"));
        const el = dialog.element;
        const notice = el.querySelector(".roll-ride-notice");
        const pool = () => Number(el.querySelector("input[name=pool]").value);
        assert.equal(notice.hidden, false, "notice shown for the capped ability");
        assert.equal(pool(), 3 + 2, "Dexterity 3 + capped Melee 2");
        const select = el.querySelector("select[name=ability]");
        select.value = "archery";
        select.dispatchEvent(new Event("change", { bubbles: true }));
        assert.equal(pool(), 3 + 1, "Dexterity 3 + Archery 1 (also capped value is 1)");
        select.value = "ride";
        select.dispatchEvent(new Event("change", { bubbles: true }));
        assert.equal(pool(), 3 + 2, "Dexterity 3 + Ride 2");
        assert.equal(notice.hidden, true, "no notice for Ride itself");
        assert.ok(el.querySelector(".roll-pool-line").textContent.includes("="), "pool line shows a total");
      } finally {
        await dialog.close();
      }
    });

    // Fails if: rolling Craft from its plain ability button preselects the wrong dropdown entry (Archery, the first option) because Craft is split into craft:base and variants.
    it("[ATTACK-ROLLABILITY-14] Craft without a variant preselects the base Craft entry", async function () {
      const actor = await createTempCharacter({ name: "Q-RA-CraftSel", int: 3, abilities: { craft: 2 } });
      const cap = await captureRollDialog(rollResult({ attribute: "intelligence" }));
      await roll(actor, "intelligence", "craft", { abilityChoice: true });
      assert.equal(cap.options.ability, "craft:base");
      assert.ok(cap.options.abilityChoices.some(c => c.value === cap.options.ability), "the preselected value exists in the list");
    });
  });
}
