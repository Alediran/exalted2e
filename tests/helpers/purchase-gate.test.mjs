import { describe, it, expect } from "vitest";
import { itemNeedsPurchaseConfirm } from "../../module/helpers/purchase-gate.mjs";

const locked = { type: "character", system: { purchaseLocked: true } };

describe("itemNeedsPurchaseConfirm", () => {
  it("asks for charm, spell, knack and background on a locked character", () => {
    for (const type of ["charm", "spell", "knack", "background"]) {
      expect(itemNeedsPurchaseConfirm(locked, { type })).toBe(true);
    }
  });
  it("skips other item types", () => {
    expect(itemNeedsPurchaseConfirm(locked, { type: "weapon" })).toBe(false);
  });
  it("skips unlocked actors and non-characters", () => {
    expect(itemNeedsPurchaseConfirm({ type: "character", system: { purchaseLocked: false } }, { type: "charm" })).toBe(false);
    expect(itemNeedsPurchaseConfirm({ type: "npc", system: { purchaseLocked: true } }, { type: "charm" })).toBe(false);
    expect(itemNeedsPurchaseConfirm(null, { type: "charm" })).toBe(false);
  });
  it("skips merged and echo grants and already confirmed items", () => {
    expect(itemNeedsPurchaseConfirm(locked, { type: "charm" }, { exalted2e: { mergedGrant: true } })).toBe(false);
    expect(itemNeedsPurchaseConfirm(locked, { type: "charm" }, { exalted2e: { echoGrant: true } })).toBe(false);
    expect(itemNeedsPurchaseConfirm(locked, { type: "charm", system: { mergedIds: ["a"] } })).toBe(false);
    expect(itemNeedsPurchaseConfirm(locked, { type: "charm", flags: { exalted2e: { purchaseConfirmed: true } } })).toBe(false);
  });
});
