import { describe, it, expect } from "vitest";
import { ManseData } from "../../../module/data/item/manse-data.mjs";
import { ComboData } from "../../../module/data/item/combo-data.mjs";
import { KnackData } from "../../../module/data/item/knack-data.mjs";

describe("ManseData.defineSchema", () => {
  const s = ManseData.defineSchema();

  it("declares the expected keys", () => {
    expect(Object.keys(s).sort()).toEqual([
      "backgroundId", "capped", "damage", "description", "descriptions", "designBeyondLimit",
      "fragility", "habitabilityReduction", "hearthstoneId", "hearthstoneReduction",
      "maintenance", "powerFailures", "powers"]);
  });

  it("bounded integer fields", () => {
    expect(s.maintenance.options).toMatchObject({ integer: true, min: 0, max: 5, initial: 0 });
    expect(s.fragility.options).toMatchObject({ integer: true, min: 0, max: 3, initial: 0 });
    expect(s.habitabilityReduction.options).toMatchObject({ integer: true, min: 0, max: 3, initial: 0 });
    expect(s.hearthstoneReduction.options).toMatchObject({ integer: true, min: 0, initial: 0 });
    expect(s.damage.options).toMatchObject({ integer: true, min: 0, initial: 0 });
    expect(s.powerFailures.options).toMatchObject({ integer: true, min: 0, initial: 0 });
  });

  it("booleans and ids default off/blank", () => {
    expect(s.designBeyondLimit.options.initial).toBe(false);
    expect(s.capped.options.initial).toBe(false);
    expect(s.backgroundId.options).toMatchObject({ blank: true, initial: "" });
    expect(s.hearthstoneId.options).toMatchObject({ blank: true, initial: "" });
    expect(s.description.options.initial).toBe("");
  });

  it("powers array element schema", () => {
    const el = s.powers.options.fields;
    expect(el.cost.options).toMatchObject({ min: 0, max: 5, initial: 1, integer: true });
    expect(el.isMaterial.options.initial).toBe(false);
    expect(el.status.options.choices).toEqual(["pending", "designed", "damaged"]);
    expect(el.status.options).toMatchObject({ initial: "pending", blank: false });
    expect(el.name.options.initial).toBe("");
  });
});

describe("ComboData.defineSchema", () => {
  const s = ComboData.defineSchema();
  it("declares keys and uid/name arrays", () => {
    expect(Object.keys(s).sort()).toEqual(["charmNames", "charmUids", "description", "descriptions"]);
    expect(s.charmUids.options.options.blank).toBe(false);
    expect(s.charmNames.options.options.blank).toBe(true);
    expect(s.description.options.initial).toBe("");
  });
});

describe("KnackData.defineSchema", () => {
  const s = KnackData.defineSchema();
  it("declares keys", () => {
    expect(Object.keys(s).sort()).toEqual([
      "description", "descriptions", "enablesDBT", "essence", "isChimera", "keywords", "prerequisites"]);
  });
  it("essence is 1..10 integer defaulting to 1", () => {
    expect(s.essence.options).toMatchObject({ initial: 1, min: 1, max: 10, integer: true });
  });
  it("flags and text defaults", () => {
    expect(s.enablesDBT.options.initial).toBe(false);
    expect(s.isChimera.options.initial).toBe(false);
    expect(s.prerequisites.options).toMatchObject({ initial: "", blank: true });
    expect(s.keywords.options.options.blank).toBe(true);
    expect(s.description.options.initial).toBe("");
  });
});
