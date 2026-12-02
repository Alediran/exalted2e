import { vi, describe, it, expect, afterEach, beforeEach } from "vitest";
import { fakeEl } from "../_helpers/fake-dom.mjs";

vi.mock("../../module/combat/multi-tick-sorcery.mjs", () => ({ emitInterruptShaping: vi.fn().mockResolvedValue() }));
vi.mock("../../module/helpers/countermagic-helpers.mjs", async (orig) => ({
  ...(await orig()),
  emitDispelSpellEffect: vi.fn().mockResolvedValue(true),
}));

const { CountermagicDialog } = await import("../../module/dialogs/countermagic-dialog.mjs");
const { emitInterruptShaping } = await import("../../module/combat/multi-tick-sorcery.mjs");
const { emitDispelSpellEffect } = await import("../../module/helpers/countermagic-helpers.mjs");

const { confirm, cancel } = CountermagicDialog.DEFAULT_OPTIONS.actions;

const spell = (circle, extra = {}) => ({ type: "spell", system: { circle, tradition: "sorcery", isCountermagic: true, ...extra } });
const charmItem = (tier, extra = {}) => ({ type: "charm", system: { countermagicTier: tier, isCountermagic: true, ...extra },
  activateCharm: vi.fn().mockResolvedValue(true) });

const shapingTarget = (state = {}, actionKey = "sorcery", flagsExtra = {}) => ({
  type: "shaping",
  combatant: { actor: { name: "Caster" }, flags: { exalted2e: { multiTickAction: { actionKey, state, ...flagsExtra } } } },
});
const effectTarget = (type, flag = {}, ae = {}) => ({
  type, ae: { name: "Fire Ward", id: "ae1", flags: { exalted2e: { spellEffect: flag } }, ...ae },
  targetActor: { id: "t1", name: "Target" },
});

function make({ target, counterActor = { name: "Me", system: {} }, eligibleCharms = [], circle = 1 } = {}) {
  const resolve = vi.fn();
  const d = new CountermagicDialog({ target, counterActor, eligibleCharms, circle }, resolve);
  d.close = vi.fn();
  return { d, resolve };
}

beforeEach(() => vi.clearAllMocks());
const origUser = game.user;
afterEach(() => { delete game.users; game.user = origUser; });

describe("CountermagicDialog basics", () => {
  it("defaults circle to 1 and localizes the title", () => {
    const { d } = make({ target: {} });
    expect(d._circle).toBe(1);
    expect(d.title).toBe("EX2E.CountermagicTitle");
  });
});

describe("CountermagicDialog._prepareContext", () => {
  it("describes a shaping target and sorts charms by tier descending", async () => {
    const lo = charmItem(1), hi = charmItem(3);
    const { d } = make({
      target: shapingTarget({ spellName: "Death of Obsidian Butterflies", circle: 3 }, "necromancy"),
      counterActor: { system: { motes: { peripheral: { value: 5, max: 10 }, personal: { value: 2, max: 4 } } } },
      eligibleCharms: [lo, hi], circle: 3,
    });
    const ctx = await d._prepareContext({});
    expect(d._eligibleCharms[0]).toBe(hi);
    expect(ctx.spellName).toBe("Death of Obsidian Butterflies");
    expect(ctx.casterName).toBe("Caster");
    expect(ctx.traditionLabel).toBe("EX2E.TraditionNecromancy");
    expect(ctx.circleLabel).toBe("EX2E.CircleVoid");
    expect([ctx.moteMin, ctx.moteMax, ctx.hasRange]).toEqual([25, 25, false]);
    expect([ctx.peripheralVal, ctx.peripheralMax, ctx.personalVal, ctx.personalMax]).toEqual([5, 10, 2, 4]);
    expect(ctx.charmRangeList).toHaveLength(2);
  });

  it("reports a mote range for a mid-tier charm against a lower circle", async () => {
    const { d } = make({ target: shapingTarget({}, "sorcery"), eligibleCharms: [charmItem(2)], circle: 1 });
    const ctx = await d._prepareContext({});
    expect([ctx.moteMin, ctx.moteMax, ctx.hasRange]).toEqual([15, 20, true]);
    expect(ctx.circleLabel).toBe("EX2E.CircleTerrestrial");
    expect(ctx.traditionLabel).toBe("EX2E.TraditionSorcery");
    expect(ctx.spellName).toBe("");
  });

  it("describes an effect-other target, taking the caster name from targetActor", async () => {
    const { d } = make({ target: effectTarget("effect-other", { spellName: "Ward", circle: 2, tradition: "sorcery" }),
      eligibleCharms: [charmItem(2)] });
    const ctx = await d._prepareContext({});
    expect(ctx.spellName).toBe("Ward");
    expect(ctx.casterName).toBe("Target");
    expect(ctx.circleLabel).toBe("EX2E.CircleCelestial");
  });

  it("describes an effect-self target and falls back to the effect name and defaults", async () => {
    const { d } = make({ target: effectTarget("effect-self"), eligibleCharms: [] });
    const ctx = await d._prepareContext({});
    expect(ctx.spellName).toBe("Fire Ward");
    expect(ctx.casterName).toBeNull();
    expect([ctx.moteMin, ctx.moteMax]).toEqual([10, 10]);
    expect(ctx.peripheralVal).toBe(0);
  });
});

describe("CountermagicDialog._onRender", () => {
  function render(d) {
    const slider = fakeEl({ value: "0" });
    const display = fakeEl(), motesInput = fakeEl(), rangeGroup = fakeEl(), fixedGroup = fakeEl(), fixedValue = fakeEl();
    const options = [{ dataset: { min: "15", max: "20" } }, { dataset: {} }];
    const charmSelect = fakeEl({ options, selectedIndex: 0 });
    const map = {
      ".mote-slider": slider, ".mote-display": display, ".motes-value": motesInput,
      ".mote-range-group": rangeGroup, ".mote-fixed-group": fixedGroup, ".mote-fixed-value": fixedValue,
      "[name=charmIndex]": charmSelect,
    };
    d.element = { querySelector: sel => map[sel] ?? null };
    d._onRender({}, {});
    return { slider, display, motesInput, rangeGroup, fixedGroup, fixedValue, charmSelect };
  }

  it("slider input mirrors its value to the display and hidden input", () => {
    const { d } = make({ target: {} });
    const r = render(d);
    r.slider.value = "17";
    r.slider.fire("input");
    expect(r.display.textContent).toBe("17m");
    expect(r.motesInput.value).toBe("17");
  });

  it("changing the charm to a ranged option shows the slider group", () => {
    const { d } = make({ target: {} });
    const r = render(d);
    r.charmSelect.selectedIndex = 0;
    r.charmSelect.fire("change");
    expect(r.rangeGroup.style.display).toBe("");
    expect(r.fixedGroup.style.display).toBe("none");
    expect([r.slider.min, r.slider.max, r.slider.value]).toEqual([15, 20, 15]);
    expect(r.display.textContent).toBe("15m");
    expect(r.motesInput.value).toBe(15);
  });

  it("changing to a fixed-cost option (no dataset) shows the fixed group at 10m", () => {
    const { d } = make({ target: {} });
    const r = render(d);
    r.charmSelect.selectedIndex = 1;
    r.charmSelect.fire("change");
    expect(r.rangeGroup.style.display).toBe("none");
    expect(r.fixedGroup.style.display).toBe("");
    expect(r.fixedValue.textContent).toBe("10m");
  });

  it("tolerates a missing DOM", () => {
    const { d } = make({ target: {} });
    d.element = { querySelector: () => null };
    expect(() => d._onRender({}, {})).not.toThrow();
  });
});

describe("CountermagicDialog confirm", () => {
  function formWith({ idx = "0", motes } = {}) {
    const form = { querySelector: sel => {
      if (sel === "[name=charmIndex]") return { value: idx };
      if (sel === "[name=motes]") return motes === undefined ? null : { value: motes };
      return null;
    } };
    return { querySelector: sel => sel === ".countermagic-dialog" ? form : null };
  }

  it("resolves false when no charm is chosen", async () => {
    const { d, resolve } = make({ target: shapingTarget(), eligibleCharms: [] });
    d.element = formWith();
    await confirm.call(d, {}, {});
    expect(resolve).toHaveBeenCalledWith(false);
    expect(d.close).toHaveBeenCalled();
  });

  it("a countermagic spell spends peripheral motes; failure resolves false", async () => {
    const counterActor = { name: "Me", spendMotes: vi.fn().mockResolvedValue(false) };
    const { d, resolve } = make({ target: shapingTarget(), counterActor, eligibleCharms: [spell(2)], circle: 1 });
    d.element = formWith({ motes: "18" });
    await confirm.call(d, {}, {});
    expect(counterActor.spendMotes).toHaveBeenCalledWith(18, "peripheral");
    expect(resolve).toHaveBeenCalledWith(false);
    expect(emitInterruptShaping).not.toHaveBeenCalled();
  });

  it("a charm activates with the mote override; the default is the tier minimum", async () => {
    const charm = charmItem(2);
    const counterActor = { name: "Me" };
    const { d, resolve } = make({ target: effectTarget("effect-self"), counterActor, eligibleCharms: [charm], circle: 2 });
    d.element = formWith();
    d._target.ae.parent = { effects: { get: () => ({}) } };
    d._target.ae.delete = vi.fn().mockResolvedValue();
    await confirm.call(d, {}, {});
    expect(charm.activateCharm).toHaveBeenCalledWith({ explicitMotesOverride: 20 });
    expect(d._target.ae.delete).toHaveBeenCalled();
    expect(resolve).toHaveBeenCalledWith(true);
  });

  it("a failed charm activation resolves false", async () => {
    const charm = charmItem(1);
    charm.activateCharm.mockResolvedValue(false);
    const { d, resolve } = make({ target: effectTarget("effect-self"), eligibleCharms: [charm] });
    d.element = formWith({ motes: "10" });
    await confirm.call(d, {}, {});
    expect(resolve).toHaveBeenCalledWith(false);
  });

  it("effect-self does not delete an effect that is already gone", async () => {
    const charm = charmItem(1);
    const { d, resolve } = make({ target: effectTarget("effect-self"), eligibleCharms: [charm] });
    d._target.ae.parent = { effects: { get: () => undefined } };
    d._target.ae.delete = vi.fn();
    d.element = formWith({ motes: "10" });
    await confirm.call(d, {}, {});
    expect(d._target.ae.delete).not.toHaveBeenCalled();
    expect(resolve).toHaveBeenCalledWith(true);
  });

  it("shaping target: interrupts the shaping when still in progress", async () => {
    const charm = charmItem(1);
    const { d, resolve } = make({ target: shapingTarget(), counterActor: { name: "Me" }, eligibleCharms: [charm] });
    d.element = formWith({ motes: "10" });
    await confirm.call(d, {}, {});
    expect(emitInterruptShaping).toHaveBeenCalledWith(d._target.combatant, "Me");
    expect(resolve).toHaveBeenCalledWith(true);
  });

  it("shaping target: already resolved warns and resolves false", async () => {
    const charm = charmItem(1);
    const target = { type: "shaping", combatant: { flags: {} } };
    const { d, resolve } = make({ target, counterActor: { name: "Me" }, eligibleCharms: [charm] });
    d.element = formWith({ motes: "10" });
    await confirm.call(d, {}, {});
    expect(ui.notifications.warn).toHaveBeenCalledWith("EX2E.CountermagicAlreadyResolved");
    expect(emitInterruptShaping).not.toHaveBeenCalled();
    expect(resolve).toHaveBeenCalledWith(false);
  });

  it("effect-other target dispels via the GM relay", async () => {
    const charm = charmItem(1);
    const { d, resolve } = make({ target: effectTarget("effect-other"), counterActor: { name: "Me" }, eligibleCharms: [charm] });
    d.element = formWith({ motes: "10" });
    await confirm.call(d, {}, {});
    expect(emitDispelSpellEffect).toHaveBeenCalledWith("t1", "ae1");
    expect(resolve).toHaveBeenCalledWith(true);
  });

  it("cancel and close without a choice both resolve false", () => {
    const a = make({ target: {} });
    cancel.call(a.d, {}, {});
    expect(a.resolve).toHaveBeenCalledWith(false);
    expect(a.d.close).toHaveBeenCalled();
    const b = make({ target: {} });
    b.d._onClose({});
    expect(b.resolve).toHaveBeenCalledWith(false);
    const c = make({ target: {} });
    c.d._resolved = true;
    c.d._onClose({});
    expect(c.resolve).not.toHaveBeenCalled();
  });
});

describe("CountermagicDialog.open", () => {
  const actorWith = items => ({ items: { contents: items } });

  it("warns and returns false when no eligible countermagic exists", async () => {
    const r = await CountermagicDialog.open(shapingTarget({ circle: 2 }), actorWith([]));
    expect(r).toBe(false);
    expect(ui.notifications.warn).toHaveBeenCalledWith("EX2E.CountermagicNoEligibleCharm");
  });

  it("filters by circle and tradition read from the target", async () => {
    const render = vi.spyOn(CountermagicDialog.prototype, "render").mockImplementation(function () { this._resolve("rendered"); });
    const items = [charmItem(2), charmItem(1)];
    const r = await CountermagicDialog.open(effectTarget("effect-self", { circle: 2, tradition: "sorcery" }), actorWith(items));
    expect(r).toBe("rendered");
    render.mockRestore();
  });

  it("effect-other needs an active GM unless the user is one", async () => {
    const items = [charmItem(1)];
    game.users = [{ isGM: true, active: false }];
    game.user = { ...game.user, isGM: false };
    const r = await CountermagicDialog.open(effectTarget("effect-other"), actorWith(items));
    expect(r).toBe(false);
    expect(ui.notifications.warn).toHaveBeenCalledWith("EX2E.CountermagicNoGMOnline");
    game.user.isGM = false;
  });

  it("necromancy shaping targets look for necromantic countermagic", async () => {
    const necro = charmItem(1, { countermagicTradition: "necromancy" });
    const render = vi.spyOn(CountermagicDialog.prototype, "render").mockImplementation(function () { this._resolve(this._eligibleCharms.length); });
    const r = await CountermagicDialog.open(shapingTarget({ circle: 1 }, "necromancy"), actorWith([necro, charmItem(1)]));
    expect(r).toBe(1);
    render.mockRestore();
  });
});
