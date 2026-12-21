import { describe, it, expect, beforeAll } from "vitest";
import { MartialArtsStyleData } from "../../module/data/item/martial-arts-style-data.mjs";

describe("MartialArtsStyleData schema", () => {
  let schema;
  beforeAll(() => { schema = MartialArtsStyleData.defineSchema(); });

  it("has tier field defaulting to terrestrial", () => {
    expect(schema).toHaveProperty("tier");
    expect(schema.tier.initial).toBe("terrestrial");
    expect(schema.tier.options.choices).toEqual(["terrestrial", "celestial", "sidereal"]);
  });
  it("has nativeExaltType as a blank StringField", () => {
    expect(schema).toHaveProperty("nativeExaltType");
    expect(schema.nativeExaltType.options.blank).toBe(true);
  });
  it("has weapons as an ArrayField", () => {
    expect(schema).toHaveProperty("weapons");
    // Verify that weapons is now an ArrayField (has .options property typical of ArrayField)
    // and check that it doesn't have the "blank" property that StringField had
    expect(schema.weapons.options).toBeDefined();
    expect(schema.weapons.options.blank).toBeUndefined();
  });
  it("has armor limit defaulting to heavy with four levels", () => {
    expect(schema.armor.initial).toBe("heavy");
    expect(schema.armor.options.choices).toEqual(["none", "light", "medium", "heavy"]);
    expect(schema).not.toHaveProperty("allowsArmor");
  });
  it("migrates old allowsArmor booleans", () => {
    expect(MartialArtsStyleData.migrateData({ allowsArmor: false }).armor).toBe("none");
    expect(MartialArtsStyleData.migrateData({ allowsArmor: true }).armor).toBe("heavy");
    expect(MartialArtsStyleData.migrateData({ allowsArmor: false, armor: "light" }).armor).toBe("light");
  });
  it("has description as HTMLField", () => {
    expect(schema).toHaveProperty("description");
  });
});
