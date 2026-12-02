import { describe, it, expect } from "vitest";
import { collectPermanentTraitChanges } from "../../module/documents/purchase-mode-math.mjs";

const actor = (system) => ({ system });

describe("collectPermanentTraitChanges - remaining trait paths", () => {
  it("essence change yields labelled increase/reduction and skips unchanged", () => {
    const a = actor({ essence: { value: 2 } });
    const up = collectPermanentTraitChanges({ system: { essence: { value: 3 } } }, a);
    expect(up).toEqual([{ path: "system.essence.value", label: "EX2E.EssencePermanent", oldValue: 2, newValue: 3, kind: "increase" }]);
    const down = collectPermanentTraitChanges({ system: { essence: { value: 1 } } }, a);
    expect(down[0].kind).toBe("reduction");
    expect(collectPermanentTraitChanges({ system: { essence: { value: 2 } } }, a)).toEqual([]);
  });

  it("willpower max change is reported; missing old value defaults to 0", () => {
    const out = collectPermanentTraitChanges({ system: { willpower: { max: 6 } } }, actor({}));
    expect(out).toEqual([{ path: "system.willpower.max", label: "EX2E.Willpower", oldValue: 0, newValue: 6, kind: "increase" }]);
    expect(collectPermanentTraitChanges({ system: { willpower: { max: 5 } } }, actor({ willpower: { max: 5 } }))).toEqual([]);
    expect(collectPermanentTraitChanges({ system: { willpower: { max: 4 } } }, actor({ willpower: { max: 5 } }))[0].kind).toBe("reduction");
  });

  it("virtue change uses capitalised i18n key", () => {
    const a = actor({ virtues: { compassion: { value: 2 } } });
    const out = collectPermanentTraitChanges({ system: { virtues: { compassion: { value: 4 } } } }, a);
    expect(out[0]).toMatchObject({ label: "EX2E.VirtueCompassion", oldValue: 2, newValue: 4, kind: "increase" });
    expect(collectPermanentTraitChanges({ system: { virtues: { compassion: { value: 2 } } } }, a)).toEqual([]);
    expect(collectPermanentTraitChanges({ system: { virtues: { conviction: { value: 1 } } } }, a)[0].oldValue).toBe(0);
  });

  it("alchemical slot changes default old value to 4 and pick the right label", () => {
    const out = collectPermanentTraitChanges(
      { system: { splat: { alchemical: { dedicatedSlots: 6, generalSlots: 3 } } } }, actor({}));
    const ded = out.find(r => r.path.endsWith("dedicatedSlots"));
    const gen = out.find(r => r.path.endsWith("generalSlots"));
    expect(ded).toMatchObject({ label: "EX2E.SlotDedicated", oldValue: 4, newValue: 6, kind: "increase" });
    expect(gen).toMatchObject({ label: "EX2E.SlotGeneral", oldValue: 4, newValue: 3, kind: "reduction" });
    expect(collectPermanentTraitChanges({ system: { splat: { alchemical: { generalSlots: 4 } } } }, actor({}))).toEqual([]);
  });

  it("unknown attribute key falls back to the raw key as label", () => {
    const out = collectPermanentTraitChanges({ system: { attributes: { bogus: { value: 2 } } } }, actor({}));
    expect(out[0]).toMatchObject({ label: "bogus", oldValue: 0, newValue: 2 });
  });

  it("null/undefined changed yields no rows", () => {
    expect(collectPermanentTraitChanges(null, actor({}))).toEqual([]);
    expect(collectPermanentTraitChanges(undefined, actor({}))).toEqual([]);
  });

  it("craft variants: per-element diff, name fallback chain, appended/removed variants", () => {
    const a = actor({ abilities: { craft: { variants: [
      { name: "Smithing", value: 2 }, { name: "Weaving", value: 1 }, { name: "Old", value: 3 }
    ] } } });
    const changed = { system: { abilities: { craft: { variants: [
      { name: "Smithing", value: 3 },   // increase
      { name: "Weaving", value: 1 },    // unchanged
      { name: "", value: 0 },           // reduction, name falls back to old
      { name: "", value: 2 },           // new, nameless -> index label
    ] } } } };
    const out = collectPermanentTraitChanges(changed, a);
    expect(out.map(r => r.path)).toEqual([
      "system.abilities.craft.variants.0.value",
      "system.abilities.craft.variants.2.value",
      "system.abilities.craft.variants.3.value",
    ]);
    expect(out[0]).toMatchObject({ label: "EX2E.AbilityCraft: Smithing", kind: "increase", oldValue: 2, newValue: 3 });
    expect(out[1]).toMatchObject({ label: "EX2E.AbilityCraft: Old", kind: "reduction" });
    expect(out[2]).toMatchObject({ label: "EX2E.AbilityCraft: 4", kind: "increase", oldValue: 0 });
  });

  it("craft variants with no prior variants treat old list as empty", () => {
    const out = collectPermanentTraitChanges(
      { system: { abilities: { craft: { variants: [{ name: "Glass", value: 1 }] } } } }, actor({}));
    expect(out).toHaveLength(1);
    expect(out[0].oldValue).toBe(0);
  });
});
