import { sweep }               from "../_helpers/cleanup.mjs";
import { assertTestWorld }     from "../_helpers/world.mjs";
import { createTempCharacter } from "../_helpers/actors.mjs";
import { manseBudgetState }    from "../../../module/helpers/manse-geomancy.mjs";
import { waitFor, deleteNewMessages } from "../_helpers/wait.mjs";

/** Prepared item-sheet context for a manse (what the sheet template actually renders from). */
async function sheetContext(manse) {
  return manse.sheet._prepareContext({});
}

export function registerManse(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("manse item — data layer", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    // Fails if: ManseData loses the powers[] sub-schema defaults (status "pending",
    // isMaterial false) or the per-power cost max of 5, or the link ids stop persisting.
    it("[DATA-MANSE-01] manse stores backgroundId, hearthstoneId, and powers", async () => {
      const actor = await createTempCharacter({ name: "Manse Test Actor" });
      const [manse] = await actor.createEmbeddedDocuments("Item", [{
        name: "Iron Hills Manse", type: "manse",
        system: {
          backgroundId:  "test-bg-id",
          hearthstoneId: "test-hs-id",
          powers:        [{ name: "Archive", cost: 1 }]
        }
      }]);
      assert.equal(manse.system.backgroundId,       "test-bg-id", "backgroundId stored");
      assert.equal(manse.system.hearthstoneId,      "test-hs-id", "hearthstoneId stored");
      assert.equal(manse.system.powers.length,      1,            "one power stored");
      assert.equal(manse.system.powers[0].name,     "Archive",    "power name stored");
      // Schema-filled defaults for the fields the caller omitted.
      assert.equal(manse.system.powers[0].isMaterial, false,      "isMaterial defaults to false");
      assert.equal(manse.system.powers[0].status,   "pending",    "status defaults to pending");
      assert.equal(manse.system.maintenance,        0,            "maintenance defaults to 0");
      assert.equal(manse.system.designBeyondLimit,  false,        "DBL defaults to false");
      // Bounds: power cost max is 5; an out-of-range value must never be stored.
      try {
        await manse.update({ "system.powers": [{ name: "Archive", cost: 9 }] });
      } catch (_e) { /* rejected by validation: expected */ }
      assert.ok(manse.system.powers[0].cost <= 5, "power cost never exceeds the schema max of 5");
    });

    // Fails if: manseBudgetState stops summing the stored powers' costs into `used`, or
    // the total/remaining arithmetic (rating*2 base) changes.
    it("[DATA-MANSE-02] usedBudget equals sum of all power costs", async () => {
      const actor = await createTempCharacter({ name: "Manse Budget Actor" });
      const [manse] = await actor.createEmbeddedDocuments("Item", [{
        name: "Summit Manse", type: "manse",
        system: {
          powers: [
            { name: "Archive",             cost: 1 },
            { name: "Bound Servant Force", cost: 2 }
          ]
        }
      }]);
      const s = manseBudgetState(manse.system, 3);
      assert.equal(s.used, 3, "used budget is the sum of the stored power costs (1 + 2)");
      assert.equal(s.total, 6, "rating 3 manse with no drawbacks has 6 points");
      assert.equal(s.remaining, 3, "remaining = total - used");
      assert.equal(s.over, false, "not over budget");
    });

    // Fails if: the sheet's addMansePower action stops appending a { name: "", cost: 1 } entry
    // (or the budget stops counting it).
    it("[DATA-MANSE-03] adding a power appends an entry with default cost 1", async () => {
      const actor = await createTempCharacter({ name: "Manse Add Actor" });
      const [manse] = await actor.createEmbeddedDocuments("Item", [{
        name: "Stone Peak Manse", type: "manse",
        system: { powers: [] }
      }]);
      await manse.sheet.options.actions.addMansePower.call(manse.sheet, null, null);
      assert.equal(manse.system.powers.length,    1, "power appended");
      assert.equal(manse.system.powers[0].cost,   1, "default cost is 1");
      assert.equal(manse.system.powers[0].name,   "", "custom power starts unnamed");
      await manse.sheet.options.actions.addMansePower.call(manse.sheet, null, null);
      assert.equal(manse.system.powers.length,    2, "second add appends, not replaces");
      assert.equal(manseBudgetState(manse.system, 3).used, 2, "budget counts both added powers");
    });

    // Fails if: the sheet's deleteMansePower action removes the wrong index, ignores
    // data-power-index, or stops guarding against a non-numeric index.
    it("[DATA-MANSE-04] deleting a power removes the correct index", async () => {
      const actor = await createTempCharacter({ name: "Manse Delete Actor" });
      const [manse] = await actor.createEmbeddedDocuments("Item", [{
        name: "Wind Peak Manse", type: "manse",
        system: {
          powers: [
            { name: "Archive",             cost: 1 },
            { name: "Bound Servant Force", cost: 2 }
          ]
        }
      }]);
      const del = manse.sheet.options.actions.deleteMansePower;
      await del.call(manse.sheet, null, { dataset: { powerIndex: "x" } });
      assert.equal(manse.system.powers.length, 2, "non-numeric index is a no-op");
      await del.call(manse.sheet, null, { dataset: { powerIndex: "0" } });
      assert.equal(manse.system.powers.length,      1,                      "one power remains");
      assert.equal(manse.system.powers[0].name,     "Bound Servant Force",  "correct power remains");
      assert.equal(manseBudgetState(manse.system, 3).used, 2, "budget reflects the remaining power only");
    });

    // Fails if: the sheet context stops deriving the manse rating from the linked Background's
    // live value (or stops treating an unlinked manse as rating 0), or the budget base
    // stops scaling with that rating.
    it("[DATA-MANSE-05] rating derives from linked background value", async () => {
      const actor = await createTempCharacter({ name: "Manse Rating Actor" });
      const [bg] = await actor.createEmbeddedDocuments("Item", [{
        name: "Manse", type: "background", system: { value: 3 }
      }]);
      const [manse] = await actor.createEmbeddedDocuments("Item", [{
        name: "Iron Hills Manse", type: "manse",
        system: { backgroundId: bg.id }
      }]);
      let ctx = await sheetContext(manse);
      assert.equal(ctx.manseRating, 3, "rating comes from the linked background");
      assert.equal(ctx.manseBudget.base, 6, "budget base is rating * 2");
      assert.equal(ctx.manseConstruction.effectiveRating, 3, "no Power Failures: effective rating = rating");

      await bg.update({ "system.value": 4 });
      ctx = await sheetContext(manse);
      assert.equal(ctx.manseRating, 4, "rating follows the background's new value");
      assert.equal(ctx.manseBudget.base, 8, "budget base follows the new rating");

      await manse.update({ "system.backgroundId": "" });
      ctx = await sheetContext(manse);
      assert.equal(ctx.manseRating, 0, "unlinked manse has rating 0");
    });
  });

  describe("Manse geomancy — Phase 1", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    // Fails if: the geomancy drawbacks/DBL stop feeding the sheet's budget (rating 5:
    // base 10 + drawbacks 2+2+1 + hearthstone sacrifice 1 + DBL 10 = 26), or the
    // maintenance max of 5 / fragility max of 3 bounds are lost.
    it("[DATA-MANSE-06] geomancy fields, DBL, and power isMaterial persist", async () => {
      const actor = await createTempCharacter({ name: "Q-MG-Persist" });
      const [bg] = await actor.createEmbeddedDocuments("Item", [{
        name: "Q Demesne", type: "background", system: { value: 5, backgroundType: "manse" }
      }]);
      const [manse] = await actor.createEmbeddedDocuments("Item", [{
        name: "Q Manse", type: "manse",
        system: {
          backgroundId: bg.id,
          maintenance: 2, fragility: 1, habitabilityReduction: 1,
          hearthstoneReduction: 1, designBeyondLimit: true,
          powers: [{ name: "Fortress", cost: 3, isMaterial: true }],
        }
      }]);
      const b = (await sheetContext(manse)).manseBudget;
      assert.equal(b.base, 10, "base = rating * 2");
      assert.equal(b.drawbackPoints, 5, "maintenance 2 + fragility 1*2 + habitability 1");
      assert.equal(b.sacrificePoints, 1, "hearthstone reduction grants 1 point");
      assert.equal(b.dblPoints, 10, "DBL grants 10 at rating 5");
      assert.equal(b.total, 26, "total budget");
      assert.equal(b.used, 3, "Fortress costs 3");
      assert.equal(b.remaining, 23, "remaining budget");
      assert.equal(manse.system.powers[0].isMaterial, true, "isMaterial persisted");

      // DBL only pays out at rating 5.
      await bg.update({ "system.value": 4 });
      assert.equal((await sheetContext(manse)).manseBudget.dblPoints, 0, "DBL grants nothing below rating 5");

      // Schema bounds: maintenance max 5, fragility max 3.
      try { await manse.update({ "system.maintenance": 9 }); } catch (_e) { /* expected */ }
      assert.ok(manse.system.maintenance <= 5, "maintenance never exceeds 5");
      try { await manse.update({ "system.fragility": 9 }); } catch (_e) { /* expected */ }
      assert.ok(manse.system.fragility <= 3, "fragility never exceeds 3");
    });

  });

  describe("Manse powers — Phase 2a", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    // Fails if: MansePowerData loses its defaults (cost 1, flags false, empty aspect arrays) or
    // cost max of 5, or the stored item stops feeding mansePowerEligible correctly
    // (aspect-favored discount, over-rating check).
    it("[DATA-MANSE-08] manse-power item persists its fields", async () => {
      const actor = await createTempCharacter({ name: "Q-MP-Persist" });
      const { mansePowerEligible } = await import("../../../module/helpers/manse-geomancy.mjs");
      await actor.createEmbeddedDocuments("Item", [
        {
          name: "Fortress", type: "manse-power",
          system: { cost: 3, aspectFavored: ["earth"], onlyAspect: [], abilityReq: "War 4", multiPurchase: true, isMaterial: false }
        },
        { name: "Bare Power", type: "manse-power", system: {} }
      ]);
      // createEmbeddedDocuments may not return the documents in input order: look them up by name.
      const p    = actor.items.find(i => i.name === "Fortress");
      const bare = actor.items.find(i => i.name === "Bare Power");
      assert.deepEqual(p.system.aspectFavored, ["earth"], "aspectFavored persisted");
      assert.equal(p.system.multiPurchase, true, "multiPurchase persisted");

      // Defaults when nothing is supplied.
      assert.equal(bare.system.cost, 1, "default cost is 1");
      assert.equal(bare.system.multiPurchase, false, "multiPurchase defaults to false");
      assert.equal(bare.system.isMaterial, false, "isMaterial defaults to false");
      assert.deepEqual(bare.system.aspectFavored, [], "aspectFavored defaults to []");

      // The stored item drives eligibility: earth-aspect manse gets a 1-point discount (3 -> 2).
      const low = mansePowerEligible(p.system, { rating: 1, manseAspect: "earth" });
      assert.equal(low.effectiveCost, 2, "aspect-favored discount applied");
      assert.deepEqual(low.reasons, ["over-rating"], "cost 2 exceeds rating 1");
      const ok = mansePowerEligible(p.system, { rating: 2, manseAspect: "earth" });
      assert.equal(ok.eligible, true, "eligible at rating 2 for the favored aspect");
      assert.equal(mansePowerEligible(p.system, { rating: 2, manseAspect: "fire" }).eligible, false,
        "no discount for another aspect: cost 3 exceeds rating 2");

      // Bounds: cost max is 5.
      try { await p.update({ "system.cost": 9 }); } catch (_e) { /* expected */ }
      assert.ok(p.system.cost <= 5, "cost never exceeds the schema max of 5");
    });

    it("[DATA-MANSE-09] picker snapshot pushes onto the manse's powers[] and budget counts it", async () => {
      const actor = await createTempCharacter({ name: "Q-MP-Add" });
      const [bg] = await actor.createEmbeddedDocuments("Item", [{ name: "Mountain Manse", type: "background", system: { value: 3, backgroundType: "manse" } }]);
      const [manse] = await actor.createEmbeddedDocuments("Item", [{ name: "Q Manse", type: "manse", system: { backgroundId: bg.id, powers: [] } }]);

      const { MansePowerPickerDialog } = await import("../../../module/dialogs/manse-power-picker-dialog.mjs");
      const origPrompt = MansePowerPickerDialog.prompt;
      MansePowerPickerDialog.prompt = async () => ({ name: "Fortress", cost: 2, isMaterial: false });
      try {
        await manse.sheet.render(true);
        await waitFor(() => manse.sheet.rendered && !!manse.sheet.element);
        const btn = await waitFor(() => manse.sheet.element.querySelector("[data-action='addMansePowerFromCatalog']"));
        btn.click();
        await waitFor(() => (manse.system.powers ?? []).some(p => p.name === "Fortress"));
        const power = manse.system.powers.find(p => p.name === "Fortress");
        assert.ok(power, "snapshot pushed onto powers[]");
        assert.equal(power.cost, 2, "snapshot cost stored");

        const s = manseBudgetState(manse.system, 3);
        assert.equal(s.used, 2, "budget counts the added power");
      } finally {
        MansePowerPickerDialog.prompt = origPrompt;
        await manse.sheet.close();
      }
    });
  });

  describe("Manse construction & Power Failure — Phase 3", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    // Fails if: applyManseDamage stops cascading failures with the Fragility-scaled threshold
    // (rating 3, fragility 2: thresholds 15/10/5 so 50 damage -> 3 failures, 20 carried over),
    // stops persisting damage/powerFailures, stops posting one card per failure plus a
    // destroyed card, or the sheet's effective rating stops following powerFailures.
    it("[DATA-MANSE-10] applyManseDamage cascades Power Failures and destroys a low-rating manse", async () => {
      const actor = await createTempCharacter({ name: "Q-MC-Dmg" });
      const [bg] = await actor.createEmbeddedDocuments("Item", [{ name: "Wee Demesne", type: "background", system: { value: 3, backgroundType: "manse" } }]);
      const [manse] = await actor.createEmbeddedDocuments("Item", [{ name: "Q Manse", type: "manse", system: { backgroundId: bg.id, fragility: 2, powers: [] } }]);
      const { applyManseDamage } = await import("../../../module/combat/manse-construction.mjs");
      const before = new Set(game.messages.map(m => m.id));
      try {
        // eff 3 -> th 15 (dmg 35, pf 1); eff 2 -> th 10 (25, pf 2); eff 1 -> th 5 (20, pf 3); eff 0 stops.
        await applyManseDamage(manse, 50);
        assert.equal(manse.system.powerFailures, 3, "three cascaded failures (rating 3 -> 0)");
        assert.equal(manse.system.damage, 20, "remaining damage carried after the cascade");
        assert.equal((await sheetContext(manse)).manseConstruction.effectiveRating, 0, "effective rating 0 (destroyed)");
        const emitted = game.messages.filter(m => !before.has(m.id)).length;
        assert.equal(emitted, 4, "one card per Power Failure (3) plus the destroyed card");
      } finally {
        await deleteNewMessages(before);
      }
    });

    it("[DATA-MANSE-11] rollDesignPower respects the Lore/Occult prerequisite (no state change when unmet)", async () => {
      const actor = await createTempCharacter({ name: "Q-MC-Prereq" });
      await actor.update({ "system.abilities.lore.value": 1, "system.abilities.occult.value": 1 });
      const [manse] = await actor.createEmbeddedDocuments("Item", [{
        name: "Q Manse2", type: "manse",
        system: { powers: [{ name: "Fortress", cost: 3, isMaterial: false, status: "pending" }] }
      }]);
      const { rollDesignPower } = await import("../../../module/combat/manse-construction.mjs");
      await rollDesignPower(manse, 0);  // needs Lore & Occult 5; owner has 1 -> guarded, no roll
      assert.equal(manse.system.powers[0].status, "pending", "status unchanged when prereq unmet");
    });
  });
}
