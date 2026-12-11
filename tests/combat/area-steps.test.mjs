// tests/combat/area-steps.test.mjs
// The shared bodies of the area attack card buttons. Foundry-bound pieces are injected through `deps`.
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  performAreaResist, areaFinalDamage, performAreaApply, removeAreaTemplate,
} from "../../module/combat/area-steps.mjs";

afterEach(() => { delete globalThis.canvas; });

const makeTarget = (rollData = {}) => ({
  id: "t1", name: "Target", getRollData: () => rollData,
});

describe("performAreaResist", () => {
  const rollData = { attributes: { stamina: { value: 3 } }, abilities: { resistance: { value: 2 } } };

  it("parses the pool string against attributes and abilities and rolls that many dice", async () => {
    const roll = vi.fn(async () => ({ successes: 4 }));
    const out = await performAreaResist(
      { target: makeTarget(rollData), areaResist: { pool: "stamina+resistance", difficulty: 3 } }, { roll });
    expect(roll).toHaveBeenCalledWith(5);
    expect(out.successes).toBe(4);
    expect(out.passed).toBe(true);
    expect(out.result).toEqual({ successes: 4 });
  });

  it("falls back to a root numeric key and to the default pool string", async () => {
    const roll = vi.fn(async () => ({ successes: 1 }));
    await performAreaResist({ target: makeTarget({ ...rollData, luck: 2 }), areaResist: { pool: "luck+stamina" } }, { roll });
    expect(roll).toHaveBeenLastCalledWith(5);
    await performAreaResist({ target: makeTarget(rollData), areaResist: {} }, { roll });
    expect(roll).toHaveBeenLastCalledWith(5);
  });

  it("rolls at least 1 die", async () => {
    const roll = vi.fn(async () => ({ successes: 0 }));
    const out = await performAreaResist({ target: makeTarget({}), areaResist: { pool: "stamina+resistance", difficulty: 1 } }, { roll });
    expect(roll).toHaveBeenCalledWith(1);
    expect(out).toMatchObject({ successes: 0, passed: false });
  });

  it("defaults difficulty to 1 and successes to 0", async () => {
    const out = await performAreaResist({ target: makeTarget(rollData), areaResist: {} }, { roll: async () => ({}) });
    expect(out.successes).toBe(0);
    expect(out.passed).toBe(false);
    const ok = await performAreaResist({ target: makeTarget(rollData), areaResist: {} }, { roll: async () => ({ successes: 1 }) });
    expect(ok.passed).toBe(true);
  });

  it("a target without getRollData rolls 1 die", async () => {
    const roll = vi.fn(async () => ({ successes: 0 }));
    await performAreaResist({ target: { name: "x" }, areaResist: { pool: "stamina" } }, { roll });
    expect(roll).toHaveBeenCalledWith(1);
  });
});

describe("areaFinalDamage", () => {
  it("reduce subtracts successes with a floor of 0", () => {
    expect(areaFinalDamage({ rawDamage: 8, effect: "reduce", successes: 3 })).toBe(5);
    expect(areaFinalDamage({ rawDamage: 2, effect: "reduce", successes: 5 })).toBe(0);
  });
  it("avoid or anything else keeps the raw damage", () => {
    expect(areaFinalDamage({ rawDamage: 8, effect: "avoid", successes: 3 })).toBe(8);
    expect(areaFinalDamage({ rawDamage: 8, effect: undefined, successes: 3 })).toBe(8);
  });
});

describe("performAreaApply", () => {
  const makeApplyTarget = () => ({
    id: "t1", name: "Target",
    _source: { system: { health: { damage: { bashing: 1 } } } },
    applyDamage: vi.fn(async () => {}),
  });
  const clone = o => JSON.parse(JSON.stringify(o));

  it("applies damage and returns the undo data with the health from before", async () => {
    const target = makeApplyTarget();
    const out = await performAreaApply({ target, damage: 4, damageType: "lethal", deps: { deepClone: clone } });
    expect(target.applyDamage).toHaveBeenCalledWith(4, "lethal");
    expect(out).toEqual({ targetId: "t1", targetName: "Target", before: { damage: { bashing: 1 } } });
  });

  it("the before snapshot is a copy, not the live source", async () => {
    const target = makeApplyTarget();
    const out = await performAreaApply({ target, damage: 1, damageType: "bashing", deps: { deepClone: clone } });
    expect(out.before).not.toBe(target._source.system.health);
  });

  it("does nothing and returns null for 0 damage", async () => {
    const target = makeApplyTarget();
    const out = await performAreaApply({ target, damage: 0, damageType: "lethal", deps: { deepClone: clone } });
    expect(target.applyDamage).not.toHaveBeenCalled();
    expect(out).toBeNull();
  });
});

describe("removeAreaTemplate", () => {
  it("deletes the Region on the active scene", async () => {
    const deleteEmbeddedDocuments = vi.fn(async () => {});
    globalThis.canvas = { scene: { deleteEmbeddedDocuments } };
    expect(await removeAreaTemplate({ regionId: "r1" })).toBe(true);
    expect(deleteEmbeddedDocuments).toHaveBeenCalledWith("Region", ["r1"]);
  });
  it("returns false with no region id or no scene", async () => {
    globalThis.canvas = { scene: null };
    expect(await removeAreaTemplate({ regionId: "r1" })).toBe(false);
    globalThis.canvas = { scene: { deleteEmbeddedDocuments: vi.fn() } };
    expect(await removeAreaTemplate({ regionId: "" })).toBe(false);
  });
});
