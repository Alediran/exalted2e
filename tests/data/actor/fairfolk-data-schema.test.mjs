import { describe, it, expect } from "vitest";
import { FairFolkData, GRACE_CASTE_ABILITIES } from "../../../module/data/actor/fairfolk-data.mjs";
import { HazardDamageBehaviorType } from "../../../module/data/region-behaviors/hazard-damage.mjs";

describe("FairFolkData.defineSchema", () => {
  const s = FairFolkData.defineSchema();

  it("declares the top-level sections", () => {
    for (const k of ["concept", "motivation", "player", "rank", "caste", "shadowedCaste", "court", "attributes", "abilities", "virtues", "graces",
      "willpower", "essence", "motes", "gossamer", "soak", "health", "experience", "purchaseLog", "trainingLedger", "biography", "notes", "purchaseLocked"])
      expect(s, k).toHaveProperty(k);
  });

  it("rank / caste choices", () => {
    expect(s.rank.options.choices).toEqual(["", "noble", "heroicCommoner", "commoner"]);
    expect(s.caste.options.choices).toEqual(["", "cup", "ring", "sword", "staff", "heart"]);
    expect(s.shadowedCaste.options.choices).toEqual(s.caste.options.choices);
  });

  it("nine attributes with 1-5 values defaulting to 1", () => {
    const attrs = s.attributes.fields;
    expect(Object.keys(attrs)).toHaveLength(9);
    for (const a of Object.values(attrs)) expect(a.fields.value.options).toMatchObject({ initial: 1, min: 1, max: 5, integer: true });
  });

  it("every grace-caste ability exists in the schema with the expected default attribute", () => {
    const abils = s.abilities.fields;
    for (const list of Object.values(GRACE_CASTE_ABILITIES)) for (const k of list) expect(abils, k).toHaveProperty(k);
    expect(abils.dodge.fields.defaultAttribute.options.initial).toBe("dexterity");
    expect(abils.integrity.fields.defaultAttribute.options.initial).toBe("manipulation");
    expect(abils.melee.fields.value.options).toMatchObject({ initial: 0, min: 0, max: 5 });
    expect(abils.melee.fields.caste.options.initial).toBe(false);
    expect(abils.melee.fields.specialties.options.fields.value.options).toMatchObject({ initial: 1, min: 1, max: 3 });
  });

  it("virtues, graces, willpower, essence", () => {
    for (const v of ["compassion", "conviction", "temperance", "valor"]) {
      expect(s.virtues.fields[v].fields.value.options).toMatchObject({ initial: 1, min: 1, max: 5 });
      expect(s.virtues.fields[v].fields.channeled.options.initial).toBe(false);
    }
    for (const g of ["cup", "ring", "staff", "sword"]) expect(s.graces.fields[g].fields.soak.options).toMatchObject({ initial: 0, max: 5 });
    expect(s.graces.fields.heart.fields).not.toHaveProperty("soak");
    expect(s.willpower.fields.value.options.initial).toBe(5);
    expect(s.willpower.fields.max.options).toMatchObject({ initial: 5, min: 1, max: 10 });
    expect(s.essence.fields.value.options).toMatchObject({ initial: 1, min: 1, max: 5 });
  });

  it("motes have only a personal pool; gossamer has no max", () => {
    expect(Object.keys(s.motes.fields)).toEqual(["personal"]);
    expect(s.motes.fields.personal.fields.value.options.max).toBe(200);
    expect(s.gossamer.fields.value.options.max).toBeUndefined();
  });

  it("soak, health and experience bounds", () => {
    expect(s.soak.fields.bashing.options.max).toBe(80);
    expect(s.soak.fields.aggravated.options.max).toBe(40);
    expect(s.health.fields.totalBoxes.options).toMatchObject({ initial: 7, min: 1, max: 500 });
    expect(s.experience.fields.total.options).toMatchObject({ initial: 0, min: 0 });
    expect(s.purchaseLocked.options.initial).toBe(false);
  });

  it("purchase log and training ledger element schemas", () => {
    expect(s.purchaseLog.options.fields.timestamp.options).toMatchObject({ integer: true, required: true });
    expect(s.purchaseLog.options.fields.note.options.blank).toBe(true);
    expect(s.trainingLedger.options.fields.xpCost.options).toMatchObject({ initial: 0, min: 0 });
  });
});

describe("HazardDamageBehaviorType.defineSchema", () => {
  const s = HazardDamageBehaviorType.defineSchema();
  it("declares expected fields and defaults", () => {
    expect(Object.keys(s).sort()).toEqual(["damageOnEntry", "damagePool", "isSupernatural", "resistDifficulty", "traumaType"]);
    expect(s.damagePool.options).toMatchObject({ initial: "5", blank: false });
    expect(s.traumaType.options).toMatchObject({ initial: "bashing", choices: ["bashing", "lethal", "aggravated"] });
    expect(s.resistDifficulty.options).toMatchObject({ initial: 3, integer: true, min: 0 });
    expect(s.damageOnEntry.options.initial).toBe(false);
    expect(s.isSupernatural.options.initial).toBe(false);
  });
  it("registers enter and turn-start events", () => {
    expect(Object.values(HazardDamageBehaviorType.events)).toHaveLength(2);
    expect(Object.values(HazardDamageBehaviorType.events).every(f => typeof f === "function")).toBe(true);
  });
});
