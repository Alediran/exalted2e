import { vi, describe, it, expect, beforeEach } from "vitest";

const evaluate = vi.fn();
vi.mock("../../module/rolls/exalted-roll.mjs", () => ({
  ExaltedRoll: class { constructor(opts) { this.opts = opts; } evaluate() { return evaluate(this.opts); } },
}));

const { JoinWarDialog } = await import("../../module/apps/join-war-dialog.mjs");
const A = JoinWarDialog.DEFAULT_OPTIONS.actions;

const commander = (wits, war, awareness = 0, name = "Cmdr") => ({
  name, system: { attributes: { wits: { value: wits } }, abilities: { war: { value: war }, awareness: { value: awareness } } },
});

function make({ unit, name = "Legion" } = {}) {
  const combatant = {
    actor: unit === null ? null : { name, system: unit ?? {} },
    setFlag: vi.fn().mockResolvedValue(),
  };
  const combat = { _recomputeTicks: vi.fn().mockResolvedValue() };
  const resolve = vi.fn();
  const d = new JoinWarDialog({ combatant, combat }, resolve);
  d.render = vi.fn(); d.close = vi.fn();
  return { d, combatant, combat, resolve };
}

const withManual = (d, value) => { d.element = { querySelector: () => (value === undefined ? null : { value }) }; };

beforeEach(() => evaluate.mockReset());

describe("JoinWarDialog._prepareContext", () => {
  it("explains a missing commander", async () => {
    const { d } = make({ unit: { formation: "close", magnitude: { value: 2 } } });
    const ctx = await d._prepareContext({});
    expect(ctx).toMatchObject({ unitName: "Legion", commanderName: null, pool: 0, formulaStr: "EX2E.JoinWarNoCommander",
      formation: "EX2E.FormationClose", rollResult: null });
  });

  it("uses the Wits+War minus magnitude pool for a formation", async () => {
    const { d } = make({ unit: { commanderActor: commander(4, 3), formation: "close", magnitude: { value: 2 } } });
    const ctx = await d._prepareContext({});
    expect(ctx.pool).toBe(5);
    expect(ctx.commanderName).toBe("Cmdr");
    expect(ctx.formulaStr).toContain("EX2E.JoinWarFormulaWar");
    expect(ctx.formulaStr).toContain("\"wits\":4");
    expect(ctx.formulaStr).toContain("\"magnitude\":2");
  });

  it("uses Wits+Awareness for an unformed unit", async () => {
    const { d } = make({ unit: { commanderActor: commander(3, 5, 2), formation: "none", magnitude: { value: 9 } } });
    const ctx = await d._prepareContext({});
    expect(ctx.pool).toBe(5);
    expect(ctx.formulaStr).toContain("EX2E.JoinWarFormulaAwareness");
    expect(ctx.formulaStr).toContain("\"awr\":2");
  });

  it("defaults formation and magnitude, and the unit name when the actor is gone", async () => {
    const { d } = make({ unit: null });
    const ctx = await d._prepareContext({});
    expect(ctx.unitName).toBe("EX2E.UnknownUnit");
    expect(ctx.formation).toBe("EX2E.FormationUnordered");
    expect(ctx.pool).toBe(0);
  });

  it("defaults missing commander stats to zero", async () => {
    const { d } = make({ unit: { commanderActor: { name: "Blank", system: {} }, formation: "none" } });
    expect((await d._prepareContext({})).pool).toBe(0);
    const war = make({ unit: { commanderActor: { name: "Blank", system: {} }, formation: "close" } });
    expect((await war.d._prepareContext({})).formulaStr).toContain("\"war\":0");
  });
});

describe("JoinWarDialog roll", () => {
  it("rolls the computed pool and stores the result", async () => {
    evaluate.mockResolvedValue({ successes: 3, diceDetails: [8, 9, 10] });
    const { d } = make({ unit: { commanderActor: commander(4, 3), formation: "close", magnitude: { value: 2 } } });
    await A.roll.call(d, {}, {});
    expect(evaluate).toHaveBeenCalledWith({ pool: 5 });
    expect(d._rollResult).toEqual({ successes: 3, diceDetails: [8, 9, 10] });
    expect(d.render).toHaveBeenCalled();
  });

  it("does nothing for an empty pool", async () => {
    const { d } = make({ unit: {} });
    await A.roll.call(d, {}, {});
    expect(evaluate).not.toHaveBeenCalled();
    expect(d.render).not.toHaveBeenCalled();
  });
});

describe("JoinWarDialog confirm / cancel", () => {
  it("a manual tick value wins over the rolled result", async () => {
    const { d, combatant, combat, resolve } = make();
    d._rollResult = { successes: 9 };
    withManual(d, "4");
    await A.confirm.call(d, {}, {});
    expect(combatant.setFlag).toHaveBeenCalledWith("exalted2e", "joinBattleSuccesses", 4);
    expect(combat._recomputeTicks).toHaveBeenCalled();
    expect(resolve).toHaveBeenCalledWith(4);
    expect(d.close).toHaveBeenCalled();
  });

  it("falls back to the rolled successes", async () => {
    const { d, combatant, resolve } = make();
    d._rollResult = { successes: 6 };
    withManual(d, "");
    await A.confirm.call(d, {}, {});
    expect(combatant.setFlag).toHaveBeenCalledWith("exalted2e", "joinBattleSuccesses", 6);
    expect(resolve).toHaveBeenCalledWith(6);
  });

  it("works when the manual input is absent", async () => {
    const { d, resolve } = make();
    d._rollResult = { successes: 1 };
    withManual(d, undefined);
    await A.confirm.call(d, {}, {});
    expect(resolve).toHaveBeenCalledWith(1);
  });

  it("warns and keeps the dialog open when there is neither a roll nor a manual value", async () => {
    const { d, combatant, resolve } = make();
    withManual(d, "abc");
    await A.confirm.call(d, {}, {});
    expect(ui.notifications.warn).toHaveBeenCalledWith("EX2E.JoinWarRollFirst");
    expect(combatant.setFlag).not.toHaveBeenCalled();
    expect(resolve).not.toHaveBeenCalled();
    expect(d.close).not.toHaveBeenCalled();
  });

  it("cancel resolves null; closing unresolved resolves null; closing after resolve does not", () => {
    const a = make();
    A.cancel.call(a.d, {}, {});
    expect(a.resolve).toHaveBeenCalledWith(null);
    const b = make();
    b.d._onClose({});
    expect(b.resolve).toHaveBeenCalledWith(null);
    const c = make();
    c.d._resolved = true;
    c.d._onClose({});
    expect(c.resolve).not.toHaveBeenCalled();
  });

  it("prompt renders a dialog and resolves through it", async () => {
    const spy = vi.spyOn(JoinWarDialog.prototype, "render").mockImplementation(function () { this._onClose({}); });
    await expect(JoinWarDialog.prompt({}, {})).resolves.toBeNull();
    expect(spy).toHaveBeenCalledWith({ force: true });
    spy.mockRestore();
  });
});
