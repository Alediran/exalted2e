import { describe, it, expect } from "vitest";
import { PoisonData } from "../../../module/data/item/poison-data.mjs";
import { DiseaseData } from "../../../module/data/item/disease-data.mjs";
import { DrugData } from "../../../module/data/item/drug-data.mjs";
import { FamiliarData } from "../../../module/data/item/familiar-data.mjs";
import { MutationData } from "../../../module/data/item/mutation-data.mjs";
import { TerrainModifierBehaviorType } from "../../../module/data/region-behaviors/terrain-modifier.mjs";

const keys = (s) => Object.keys(s).sort();

describe("PoisonData.defineSchema", () => {
  const s = PoisonData.defineSchema();
  it("keys", () => {
    expect(keys(s)).toEqual(["damage", "damageType", "description", "descriptions", "duration", "interval", "vector"]);
  });
  it("damageType choices default lethal", () => {
    expect(s.damageType.options).toMatchObject({ initial: "lethal", choices: ["bashing", "lethal", "aggravated"] });
  });
  it("text fields blank-able", () => {
    for (const k of ["damage", "interval", "duration", "vector"])
      expect(s[k].options).toMatchObject({ initial: "", blank: true });
  });
});

describe("DiseaseData.defineSchema", () => {
  const s = DiseaseData.defineSchema();
  it("keys", () => {
    expect(keys(s)).toEqual(["description", "descriptions", "duration", "morbidity", "trauma", "vector"]);
  });
  it("morbidity bounded 0-10 default 1", () => {
    expect(s.morbidity.options).toMatchObject({ initial: 1, min: 0, max: 10, integer: true });
  });
  it("text fields blank-able", () => {
    for (const k of ["trauma", "duration", "vector"]) expect(s[k].options).toMatchObject({ initial: "", blank: true });
  });
});

describe("DrugData.defineSchema", () => {
  const s = DrugData.defineSchema();
  it("keys and defaults", () => {
    expect(keys(s)).toEqual(["addiction", "description", "descriptions", "duration", "effect"]);
    expect(s.addiction.options.initial).toBe(false);
    expect(s.effect.options).toMatchObject({ initial: "", blank: true });
    expect(s.duration.options).toMatchObject({ initial: "", blank: true });
  });
});

describe("FamiliarData.defineSchema", () => {
  const s = FamiliarData.defineSchema();
  it("keys and blank defaults", () => {
    expect(keys(s)).toEqual(["backgroundId", "description", "descriptions", "linkedActorId", "species"]);
    for (const k of ["backgroundId", "linkedActorId", "species", "description"])
      expect(s[k].options).toMatchObject({ blank: true, initial: "" });
  });
});

describe("MutationData.defineSchema", () => {
  const s = MutationData.defineSchema();
  it("keys", () => {
    expect(keys(s)).toEqual(["description", "descriptions", "mutationRank", "mutationType", "pointCost"]);
  });
  it("type and rank choices", () => {
    expect(s.mutationType.options).toMatchObject({ initial: "positive", choices: ["positive", "negative", "neutral"] });
    expect(s.mutationRank.options.initial).toBe("pox");
    expect(s.mutationRank.options.choices).toEqual(["pox", "deficiency", "affliction", "debility", "blight", "deformity", "abomination"]);
  });
  it("pointCost 0-10", () => {
    expect(s.pointCost.options).toMatchObject({ initial: 0, min: 0, max: 10, integer: true });
  });
});

describe("TerrainModifierBehaviorType.defineSchema", () => {
  const s = TerrainModifierBehaviorType.defineSchema();
  it("keys", () => {
    expect(keys(s)).toEqual(["accuracyBonus", "dvBonus", "label", "soakBonus", "terrainType"]);
  });
  it("terrainType choices map to i18n keys, default elevation", () => {
    expect(s.terrainType.options.choices).toEqual({ elevation: "EX2E.TerrainTypeElevation", cover: "EX2E.TerrainTypeCover" });
    expect(s.terrainType.options).toMatchObject({ initial: "elevation", required: true });
  });
  it("bonuses are non-negative integers defaulting to 0", () => {
    for (const k of ["accuracyBonus", "dvBonus", "soakBonus"])
      expect(s[k].options).toMatchObject({ initial: 0, integer: true, min: 0 });
    expect(s.label.options).toMatchObject({ initial: "", blank: true });
  });
});
