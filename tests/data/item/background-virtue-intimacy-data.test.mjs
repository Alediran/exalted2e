import { describe, it, expect } from "vitest";
import { BackgroundData } from "../../../module/data/item/background-data.mjs";
import { VirtueFlawData } from "../../../module/data/item/virtueflaw-data.mjs";
import { IntimacyData } from "../../../module/data/item/intimacy-data.mjs";
import { MansePowerData } from "../../../module/data/item/manse-power-data.mjs";
import { ProcedureData } from "../../../module/data/item/procedure-data.mjs";

const keys = (s) => Object.keys(s).sort();

describe("BackgroundData.defineSchema", () => {
  const s = BackgroundData.defineSchema();
  it("declares expected keys", () => {
    expect(keys(s)).toEqual(["backgroundType", "deathlord", "description", "descriptions", "house", "isMonstrance", "linkedActorId", "notes", "value"]);
  });
  it("value is a 0-5 integer defaulting to 1", () => {
    expect(s.value.options).toMatchObject({ initial: 1, min: 0, max: 5, integer: true });
  });
  it("text fields are blank-able and default empty", () => {
    for (const k of ["backgroundType", "notes", "house", "deathlord", "linkedActorId"])
      expect(s[k].options).toMatchObject({ blank: true, initial: "" });
    expect(s.isMonstrance.options.initial).toBe(false);
    expect(s.description.options.initial).toBe("");
  });
});

describe("VirtueFlawData.defineSchema", () => {
  const s = VirtueFlawData.defineSchema();
  it("declares expected keys", () => {
    expect(keys(s)).toEqual(["baseVirtue", "changes", "description", "descriptions", "exaltType"]);
  });
  it("defaults to solar / compassion and disallows blank", () => {
    expect(s.exaltType.options).toMatchObject({ initial: "solar", blank: false });
    expect(s.baseVirtue.options).toMatchObject({ initial: "compassion", blank: false });
  });
  it("changes element is an AE-style key/mode/value schema with mode 2", () => {
    const el = s.changes.options.fields;
    expect(el.key.options).toMatchObject({ initial: "", blank: true });
    expect(el.mode.options).toMatchObject({ initial: 2, integer: true });
    expect(el.value.options).toMatchObject({ initial: "", blank: true });
  });
});

describe("IntimacyData.defineSchema", () => {
  const s = IntimacyData.defineSchema();
  it("declares expected keys", () => {
    expect(keys(s)).toEqual(["ablationDamage", "description", "descriptions", "intensity", "intimacyType", "positive", "strength", "subject"]);
  });
  it("type and intensity choices", () => {
    expect(s.intimacyType.options).toMatchObject({ initial: "tie", choices: ["tie", "principle"] });
    expect(s.intensity.options).toMatchObject({ initial: "minor", choices: ["minor", "major", "defining"] });
  });
  it("strength is bounded 0-10; ablation has no max", () => {
    expect(s.strength.options).toMatchObject({ initial: 0, min: 0, max: 10, integer: true });
    expect(s.ablationDamage.options).toMatchObject({ initial: 0, min: 0, integer: true });
    expect(s.ablationDamage.options.max).toBeUndefined();
  });
  it("positive defaults true, subject blank", () => {
    expect(s.positive.options.initial).toBe(true);
    expect(s.subject.options).toMatchObject({ initial: "", blank: true });
  });
});

describe("MansePowerData.defineSchema", () => {
  const s = MansePowerData.defineSchema();
  it("declares expected keys", () => {
    expect(keys(s)).toEqual(["abilityReq", "aspectFavored", "cost", "description", "descriptions", "isMaterial", "multiPurchase", "onlyAspect"]);
  });
  it("cost is 0-5 integer defaulting to 1", () => {
    expect(s.cost.options).toMatchObject({ integer: true, min: 0, max: 5, initial: 1 });
  });
  it("aspect arrays are defined", () => {
    expect(s.aspectFavored).toBeDefined();
    expect(s.onlyAspect).toBeDefined();
  });
  it("flags default off", () => {
    expect(s.multiPurchase.options.initial).toBe(false);
    expect(s.isMaterial.options.initial).toBe(false);
    expect(s.abilityReq.options).toMatchObject({ blank: true, initial: "" });
  });
});

describe("ProcedureData.defineSchema", () => {
  const s = ProcedureData.defineSchema();
  it("declares expected keys", () => {
    expect(keys(s)).toEqual(["art", "attribute", "castingTime", "description", "descriptions", "difficulty", "extended", "minDegree"]);
  });
  it("minDegree 0-3, difficulty min 1", () => {
    expect(s.minDegree.options).toMatchObject({ required: true, initial: 0, min: 0, max: 3, integer: true });
    expect(s.difficulty.options).toMatchObject({ required: true, initial: 1, min: 1, integer: true });
  });
  it("string defaults", () => {
    expect(s.art.options).toMatchObject({ initial: "", blank: true });
    expect(s.attribute.options.initial).toBe("intelligence");
    expect(s.castingTime.options).toMatchObject({ initial: "one hour", blank: false });
    expect(s.extended.options.initial).toBe(false);
  });
});
