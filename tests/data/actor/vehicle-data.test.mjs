import { describe, it, expect } from "vitest";
import { VehicleData } from "../../../module/data/actor/vehicle-data.mjs";

describe("VehicleData.defineSchema", () => {
  const s = VehicleData.defineSchema();

  it("declares the expected top-level keys", () => {
    expect(Object.keys(s).sort()).toEqual(
      ["attunement", "description", "essence", "hardness", "health", "maneuverability", "soak", "speed", "vehicleType"]);
  });

  it("vehicleType defaults to mount with four choices and no blank", () => {
    expect(s.vehicleType.options.initial).toBe("mount");
    expect(s.vehicleType.options.blank).toBe(false);
    expect(s.vehicleType.options.choices).toEqual(["mount", "warstrider", "ship", "other"]);
  });

  it("speed and maneuverability are bounded integers", () => {
    expect(s.speed.options).toMatchObject({ initial: 0, min: 0, max: 10, integer: true });
    expect(s.maneuverability.options).toMatchObject({ initial: 0, min: 0, max: 5, integer: true });
  });

  it("soak tracks three damage types starting at 0", () => {
    for (const k of ["bashing", "lethal", "aggravated"])
      expect(s.soak.fields[k].options).toMatchObject({ initial: 0, min: 0, integer: true });
    expect(s.hardness.options).toMatchObject({ initial: 0, min: 0 });
  });

  it("health starts at 7/7 and max has minimum 1", () => {
    expect(s.health.fields.value.options.initial).toBe(7);
    expect(s.health.fields.max.options).toMatchObject({ initial: 7, min: 1 });
  });

  it("essence, attunement, description defaults", () => {
    expect(s.essence.fields.value.options).toMatchObject({ initial: 0, max: 10 });
    expect(s.attunement.fields.cost.options.initial).toBe(0);
    expect(s.attunement.fields.attuned.options.initial).toBe(false);
    expect(s.description.options.initial).toBe("");
  });
});
