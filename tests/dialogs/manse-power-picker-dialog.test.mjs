import { vi, describe, it, expect, afterEach } from "vitest";
import { MansePowerPickerDialog } from "../../module/dialogs/manse-power-picker-dialog.mjs";

const pick = MansePowerPickerDialog.DEFAULT_OPTIONS.actions.pickPower;

const doc = (name, system) => ({ name, system });

function make(options = {}) {
  const resolve = vi.fn();
  const d = new MansePowerPickerDialog(options, resolve);
  d.close = vi.fn();
  return { d, resolve };
}

afterEach(() => { delete game.packs; delete game.items; });

describe("MansePowerPickerDialog constructor", () => {
  it("applies defaults", () => {
    const { d } = make();
    expect(d._rating).toBe(0);
    expect(d._aspect).toBe("");
    expect(d._existing.size).toBe(0);
    expect(d._resolved).toBe(false);
  });
  it("reads rating, aspect and existing names", () => {
    const { d } = make({ rating: 3, manseAspect: "fire", existingNames: ["A", "B"] });
    expect(d._rating).toBe(3);
    expect(d._aspect).toBe("fire");
    expect([...d._existing]).toEqual(["A", "B"]);
  });
});

describe("MansePowerPickerDialog._prepareContext", () => {
  it("groups by cost, world items override pack docs by name, flags eligibility", async () => {
    game.packs = { get: vi.fn().mockReturnValue({ getDocuments: async () => [
      doc("Zeta", { cost: 2 }), doc("Alpha", { cost: 2 }), doc("Big", { cost: 4, abilityReq: "Lore 5" }),
      doc("Dup", { cost: 1 }), doc("Once", { cost: 1 }), doc("Multi", { cost: 1, multiPurchase: true }),
      doc("Mat", { cost: 5, isMaterial: true }),
    ] }) };
    const worldItems = [{ type: "manse-power", name: "Dup", system: { cost: 3 } }, { type: "charm", name: "x", system: {} }];
    game.items = { filter: fn => worldItems.filter(fn) };
    const { d } = make({ rating: 3, existingNames: ["Once", "Multi"] });
    const ctx = await d._prepareContext({});
    expect(ctx.rating).toBe(3);
    expect(ctx.groups.map(g => g.cost)).toEqual([1, 2, 3, 4, 5]);
    const rows = Object.fromEntries(ctx.groups.flatMap(g => g.rows).map(r => [r.name, r]));
    expect(ctx.groups[1].rows.map(r => r.name)).toEqual(["Alpha", "Zeta"]);
    expect(rows.Dup.baseCost).toBe(3);               // world override
    expect(rows.Once.alreadyAdded).toBe(true);
    expect(rows.Once.eligible).toBe(false);
    expect(rows.Multi.alreadyAdded).toBe(false);
    expect(rows.Multi.eligible).toBe(true);
    expect(rows.Big.eligible).toBe(false);           // cost 4 > rating 3
    expect(rows.Big.reasons).toContain("over-rating");
    expect(rows.Big.abilityReq).toBe("Lore 5");
    expect(rows.Mat.eligible).toBe(true);            // material ignores rating
    expect(d._byName.get("Mat").isMaterial).toBe(true);
  });

  it("works with no pack and no world items", async () => {
    game.packs = { get: () => null };
    game.items = undefined;
    const { d } = make();
    const ctx = await d._prepareContext({});
    expect(ctx.groups).toEqual([]);
  });
});

describe("MansePowerPickerDialog actions", () => {
  it("pickPower resolves with the stored cost and closes", () => {
    const { d, resolve } = make();
    d._byName.set("Foo", { effectiveCost: 2, isMaterial: true });
    pick.call(d, {}, { dataset: { powerName: "Foo" } });
    expect(resolve).toHaveBeenCalledWith({ name: "Foo", cost: 2, isMaterial: true });
    expect(d.close).toHaveBeenCalled();
    d._onClose({});
    expect(resolve).toHaveBeenCalledTimes(1);
  });
  it("pickPower ignores unknown names", () => {
    const { d, resolve } = make();
    pick.call(d, {}, { dataset: { powerName: "Nope" } });
    expect(resolve).not.toHaveBeenCalled();
  });
  it("closing without a pick resolves null", () => {
    const { d, resolve } = make();
    d._onClose({});
    expect(resolve).toHaveBeenCalledWith(null);
  });
  it("prompt() renders a dialog and resolves through it", async () => {
    const spy = vi.spyOn(MansePowerPickerDialog.prototype, "render").mockImplementation(function () { this._onClose({}); });
    await expect(MansePowerPickerDialog.prompt({})).resolves.toBeNull();
    expect(spy).toHaveBeenCalledWith({ force: true });
    spy.mockRestore();
  });
});
