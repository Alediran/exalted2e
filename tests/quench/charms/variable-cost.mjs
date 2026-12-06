import { assertTestWorld }     from "../_helpers/world.mjs";
import { sweep, cleanupOnAfter } from "../_helpers/cleanup.mjs";
import { createTempCharacter } from "../_helpers/actors.mjs";
import { createTempCharm }     from "../_helpers/charms.mjs";
import { chatMessageByFlag }   from "../_helpers/messages.mjs";

/**
 * Stub `foundry.applications.api.DialogV2.wait` — the picker that
 * `ExaltedItem#_resolveVariableMoteCost` opens for per-unit and tiered mote
 * costs. Each call shifts the next value from `answers` (the integer the
 * real dialog's confirm callback would return: units for per-unit, tier
 * index for tiered, or "cancel"). Records each call's config in `calls`.
 * Throws on queue exhaustion so an unexpected dialog fails the test loudly.
 */
function stubVariableCostPicker(answers = []) {
  const queue = [...answers];
  const calls = [];
  const DialogV2 = foundry.applications.api.DialogV2;
  const orig = DialogV2.wait;
  cleanupOnAfter(() => { DialogV2.wait = orig; });
  DialogV2.wait = async (config) => {
    calls.push(config);
    if (queue.length === 0) {
      throw new Error("stubVariableCostPicker: queue exhausted — production opened more pickers than the test queued.");
    }
    return queue.shift();
  };
  return calls;
}

async function setupActor(name) {
  const actor = await createTempCharacter({ name });
  await actor.update({
    "system.essence.value":          5,
    "system.motes.peripheral.value": 20,
    "system.motes.peripheral.max":   20,
    "system.motes.personal.value":   10,
    "system.motes.personal.max":     10
  });
  return actor;
}

export function registerCharmVariableCost(context) {
  const { describe, it, before, afterEach, assert } = context;

  describe("variable mote cost — per-unit", function () {
    before(assertTestWorld);
    afterEach(sweep);

    // Fails if: _resolveVariableMoteCost stops adding floor(units / rateN) * rate to the formula's base motes, or parseCostFormula stops reading "BASE m + RATE m/UNIT" as a perUnit moteVar.
    it("[CHARM-VARCOST-01] per-unit charm spends baseline + (units × motesPerUnit) motes on activation", async function () {
      const actor = await setupActor("VarCost PerUnit Actor");
      const charm = await createTempCharm(actor, {
        name: "Per-Unit Test Charm", charmType: "simple", duration: "instant",
        cost: { formula: "2m + 3m/die" }
      });

      // The player picks 2 dice → 2 base + 2 × 3 = 8 motes.
      const calls = stubVariableCostPicker([2]);
      const ok = await charm.activateCharm({ skipXpConfirm: true });
      assert.equal(ok, true, "activateCharm should return true");

      assert.equal(calls.length, 1, "the per-unit picker opens exactly once");
      assert.equal(actor.system.motes.peripheral.value, 12, "peripheral 20 − (2 + 2×3) = 12");
      assert.equal(actor.system.motes.personal.value,   10, "personal untouched");
      assert.equal(charm.system.resolvedUnits, 2, "resolvedUnits records the 2 chosen units");

      const card = chatMessageByFlag("charmActivation", v => v?.charmId === charm.id);
      assert.ok(card, "activation card posted");
      const ledger = card.flags.exalted2e.charmActivation.ledger;
      assert.equal(ledger.moteBreakdown.fromPrimary,   8, "ledger records 8 motes spent");
      assert.equal(ledger.moteBreakdown.fromSecondary, 0);
    });
  });

  describe("variable mote cost — tiers", function () {
    before(assertTestWorld);
    afterEach(sweep);

    // Fails if: _resolveVariableMoteCost stops mapping the picked tier index to that tier's moteCost, or parseCostFormula stops reading "Xm (Label) or Ym (Label)" as a tiered moteVar.
    it("[CHARM-VARCOST-02] tiered charm spends the explicitly-selected tier cost on activation", async function () {
      const actor = await setupActor("VarCost Tier Actor");
      const charm = await createTempCharm(actor, {
        name: "Tiered Test Charm", charmType: "simple", duration: "instant",
        cost: { formula: "3m (Basic) or 7m (Enhanced)" }
      });

      // Pick tier index 1 (Enhanced, 7m).
      const calls = stubVariableCostPicker([1]);
      const ok = await charm.activateCharm({ skipXpConfirm: true });
      assert.equal(ok, true, "activateCharm should return true");

      assert.equal(calls.length, 1, "the tier picker opens exactly once");
      assert.ok(calls[0].content.includes("Basic") && calls[0].content.includes("Enhanced"),
        "picker offers both tier labels");
      assert.equal(actor.system.motes.peripheral.value, 13, "peripheral 20 − 7 = 13 (Enhanced tier)");

      const card = chatMessageByFlag("charmActivation", v => v?.charmId === charm.id);
      assert.ok(card, "activation card posted");
      const ledger = card.flags.exalted2e.charmActivation.ledger;
      assert.equal(ledger.moteBreakdown.fromPrimary, 7, "ledger records the 7m Enhanced tier, not 3m");
    });
  });

  describe("variable mote cost — zero override", function () {
    before(assertTestWorld);
    afterEach(sweep);

    // Fails if: activateCharm treats explicitMotesOverride 0 as "unset" (falsy check) and opens the picker or charges the formula's 2m base instead of 0.
    it("[CHARM-VARCOST-03] explicitMotesOverride of 0 spends 0 motes (free-cost path)", async function () {
      const actor = await setupActor("VarCost Zero Actor");
      const charm = await createTempCharm(actor, {
        name: "Free Variable Charm", charmType: "simple", duration: "instant",
        cost: { formula: "2m + 2m/die" }
      });

      // Empty queue: any picker call throws, so the override must bypass it.
      const calls = stubVariableCostPicker([]);
      const ok = await charm.activateCharm({ skipXpConfirm: true, explicitMotesOverride: 0 });
      assert.equal(ok, true, "activateCharm should return true even for 0 motes");

      assert.equal(calls.length, 0, "explicit override skips the variable-cost picker");
      assert.equal(actor.system.motes.peripheral.value, 20, "no peripheral motes spent");
      assert.equal(actor.system.motes.personal.value,   10, "no personal motes spent");

      const card = chatMessageByFlag("charmActivation", v => v?.charmId === charm.id);
      assert.ok(card, "activation card posted");
      const ledger = card.flags.exalted2e.charmActivation.ledger;
      assert.equal(ledger.moteBreakdown?.fromPrimary ?? 0, 0, "ledger records 0 motes spent");
    });
  });
}
