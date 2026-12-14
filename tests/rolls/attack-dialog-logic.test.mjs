import { vi, describe, it, expect, afterEach } from "vitest";
import { AttackDialog } from "../../module/rolls/attack-dialog.mjs";
import { fakeEl, fakeRoot, mockFormData } from "../_helpers/fake-dom.mjs";

const actions = AttackDialog.DEFAULT_OPTIONS.actions;

let restore;
afterEach(() => { restore?.(); restore = null; delete globalThis.document; });

function make(options = {}) {
  const resolve = vi.fn();
  const d = new AttackDialog(options, resolve);
  d.close = vi.fn(); d.render = vi.fn();
  return { d, resolve };
}

function charm(over = {}) {
  const { system, ...rest } = over;
  return { id: "c1", name: "Charm", system: { cost: { formula: "2m" }, keywords: [], ...system }, ...rest };
}

describe("AttackDialog._prepareContext", () => {
  it("projects charms with cost label, keywords and Unblockable/Undodgeable tags", async () => {
    const { d } = make({ charms: [
      charm({ id: "a", system: { keywords: ["Unblockable", "Undodgeable", "Other"] } }),
      { id: "b", name: "Bare" },
    ] });
    const ctx = await d._prepareContext({});
    expect(ctx.hasCharms).toBe(true);
    expect(ctx.charms[0]).toMatchObject({ id: "a", costLabel: "2m", tagLabel: "Unblockable, Undodgeable",
      keywords: ["Unblockable", "Undodgeable", "Other"] });
    expect(ctx.charms[1]).toMatchObject({ id: "b", costLabel: "", tagLabel: "", keywords: [] });
    expect(d._charms).toBe(ctx.charms);
  });

  it("passes the actor roll data into variable-cost resolution", async () => {
    const getRollData = vi.fn().mockReturnValue({ ess: 3 });
    const { d } = make({ actor: { getRollData }, charms: [charm()] });
    await d._prepareContext({});
    expect(getRollData).toHaveBeenCalled();
  });

  it("reports no charms and no virtue choices by default", async () => {
    const ctx = await make().d._prepareContext({});
    expect(ctx).toMatchObject({ hasCharms: false, virtueChoices: [] });
    expect(ctx.stuntChoices[2]).toBe("EX2E.Stunt2");
    expect(ctx.moteTypeChoices.personal).toBe("EX2E.MotesPersonal");
  });

  it("maps virtues to labelled choices and drops rating 0", async () => {
    const { d } = make({ virtues: { valor: { current: 1, value: 2 }, compassion: { value: 0 } } });
    const ctx = await d._prepareContext({});
    expect(ctx.virtueChoices).toEqual([{ key: "valor", label: "EX2E.VirtueValor", current: 1, rating: 2 }]);
  });
});

function pipTrack(values) {
  const pips = values.map(v => fakeEl({ dataset: { value: String(v) }, disabled: false }));
  const track = fakeEl({ querySelectorAll: () => pips });
  track.pips = pips;
  return track;
}

function renderSetup(options = {}, over = {}) {
  const { d } = make(options);
  const els = {
    stunt: fakeEl({ value: "0" }), first: fakeEl({ value: "0" }), second: fakeEl({ value: "0" }),
    total: fakeEl(), firstTrack: pipTrack([1, 2, 3]), secondTrack: pipTrack([1, 2]),
    motivRow: fakeEl(), rewardRow: fakeEl(), virtueRow: fakeEl(), ...over.els,
  };
  d.element = fakeRoot({
    "[name='stunt']": els.stunt, "[name='firstExcDice']": els.first, "[name='secondExcSucc']": els.second,
    ".exc-total-cost": els.total,
    ".exc-pip-track[data-exc='first']": els.firstTrack, ".exc-pip-track[data-exc='second']": els.secondTrack,
    ".stunt-motivation-row": els.motivRow, ".stunt-reward-pref-row": els.rewardRow,
    ".virtue-select-row": els.virtueRow, "[name='virtueChannelMode']:checked": over.checkedMode ?? null,
    ...(over.map ?? {}),
  }, { "[name='virtueChannelMode']": over.modeRadios ?? [], "input[data-charm-id]": over.charmBoxes ?? [] });
  return { d, els };
}

describe("AttackDialog._onRender excellency and stunt", () => {
  it("stunt selector toggles sub-rows", () => {
    const { d, els } = renderSetup();
    d._onRender({}, {});
    expect(els.motivRow.style.display).toBe("none");
    els.stunt.value = "3"; els.stunt.fire("change");
    expect(els.motivRow.style.display).toBe("");
    expect(els.rewardRow.style.display).toBe("");
  });

  it("computes the total from per-die and per-success costs", () => {
    const { d, els } = renderSetup({ firstExcMax: 6, secondExcMax: 3, firstExcCostPerDie: 2, secondExcCostPerSucc: 3 });
    els.first.value = "2"; els.second.value = "1";
    d._onRender({}, {});
    expect(els.total.textContent).toBe(2 * 2 + 1 * 3);
  });

  it("enforces the joint cap and disables pips beyond it", () => {
    const { d, els } = renderSetup({ firstExcMax: 3, secondExcMax: 2 });
    els.first.value = "9"; els.second.value = "1";
    d._onRender({}, {});
    // firstAllowed = min(3, 3-2)=1 ; second = min(2, floor((3-9)/2)) = -3 -> clamped to 0
    expect(els.first.value).toBe(1);
    expect(els.second.value).toBe(0);
    expect(els.firstTrack.pips.map(p => p.disabled)).toEqual([false, true, true]);
    expect(els.secondTrack.pips.every(p => p.disabled)).toBe(true);
  });

  it("pip clicks toggle values and update the total", () => {
    const { d, els } = renderSetup({ firstExcMax: 6, secondExcMax: 3 });
    d._onRender({}, {});
    const pip = v => ({ target: { closest: () => ({ dataset: { value: String(v) } }) } });
    els.firstTrack.fire("click", pip(2));
    expect(els.first.value).toBe(2);
    expect(els.total.textContent).toBe(2);
    els.firstTrack.fire("click", pip(2));
    expect(els.first.value).toBe(0);
    els.secondTrack.fire("click", pip(1));
    expect(els.second.value).toBe(1);
    expect(els.total.textContent).toBe(2);
    els.secondTrack.fire("click", pip(1));
    expect(els.second.value).toBe(0);
    els.firstTrack.fire("click", { target: { closest: () => null } });
    els.secondTrack.fire("click", { target: { closest: () => null } });
    expect(els.first.value).toBe(0);
  });

  it("tolerates a missing form", () => {
    const { d } = make();
    d.element = fakeRoot();
    expect(() => d._onRender({}, {})).not.toThrow();
  });

  it("shows the virtue select only in dice mode", () => {
    const radio = fakeEl();
    const checked = { value: "dice" };
    const { d, els } = renderSetup({}, { modeRadios: [radio], checkedMode: checked });
    d._onRender({}, {});
    expect(els.virtueRow.style.display).toBe("");
    checked.value = "none"; radio.fire("change");
    expect(els.virtueRow.style.display).toBe("none");
  });
});

describe("AttackDialog._onRender per-unit charm inputs", () => {
  it("builds a bounded pip track, toggles values and honours the checkbox state", () => {
    globalThis.document = { createElement: () => fakeEl({ dataset: {}, className: "" }) };
    const checkbox = fakeEl({ dataset: { charmId: "c1" }, checked: false });
    const hidden = fakeEl({ value: "1" });
    const pips = [];
    const track = fakeEl({
      dataset: { max: "3", min: "1" },
      querySelector: () => hidden,
      insertBefore: pip => pips.push(pip),
      querySelectorAll: () => pips,
    });
    const { d } = renderSetup({}, {
      charmBoxes: [checkbox],
      map: { '.charm-units-pips[data-charm-id="c1"]': track },
    });
    d._onRender({}, {});
    expect(pips).toHaveLength(3);
    expect(pips.every(p => p.disabled === true)).toBe(true);     // checkbox unchecked
    pips[1].fire("click");
    expect(hidden.value).toBe("1");                                  // ignored while unchecked
    checkbox.checked = true; checkbox.fire("change");
    expect(pips.every(p => p.disabled === false)).toBe(true);
    pips[1].fire("click");
    expect(hidden.value).toBe(2);
    expect(pips[0].classList.contains("is-filled")).toBe(true);
    expect(pips[2].classList.contains("is-filled")).toBe(false);
    pips[1].fire("click");
    expect(hidden.value).toBe(1);                                    // toggling off returns to min
    checkbox.checked = false; hidden.value = 3; checkbox.fire("change");
    expect(hidden.value).toBe(1);
  });

  it("open-ended charms use a number input that is disabled until checked and clamps typed values", () => {
    const checkbox = fakeEl({ dataset: { charmId: "c2" }, checked: false });
    const input = fakeEl({ value: "5", min: "2", max: "6", disabled: false });
    const { d } = renderSetup({}, {
      charmBoxes: [checkbox],
      map: { 'input[name="charm-units-c2"]': input },
    });
    d._onRender({}, {});
    expect(input.disabled).toBe(true);
    expect(input.value).toBe("2");
    checkbox.checked = true; checkbox.fire("change");
    expect(input.disabled).toBe(false);
    input.value = "99"; input.fire("input");
    expect(input.value).toBe(6);
    input.value = "abc"; input.fire("input");
    expect(input.value).toBe(2);
    input.value = "-4"; input.fire("input");
    expect(input.value).toBe(2);
  });

  it("an open-ended input without a max is unbounded above, and unchecking without a min resets to 0", () => {
    const checkbox = fakeEl({ dataset: { charmId: "c3" }, checked: true });
    const input = fakeEl({ value: "40", min: "", max: "", disabled: false });
    const { d } = renderSetup({}, { charmBoxes: [checkbox], map: { 'input[name="charm-units-c3"]': input } });
    d._onRender({}, {});
    input.fire("input");
    expect(input.value).toBe(40);
    checkbox.checked = false; checkbox.fire("change");
    expect(input.value).toBe(0);
  });

  it("skips charms that have neither a pip track nor a number input", () => {
    const checkbox = fakeEl({ dataset: { charmId: "c4" } });
    const { d } = renderSetup({}, { charmBoxes: [checkbox] });
    expect(() => d._onRender({}, {})).not.toThrow();
  });
});

describe("AttackDialog confirmAttack", () => {
  function confirm(data, options = {}, charms) {
    const { d, resolve } = make(options);
    d.element = { querySelector: () => ({}) };
    if (charms) d._charms = charms;
    restore = mockFormData(data);
    actions.confirmAttack.call(d, {}, {});
    return { d, resolve, payload: resolve.mock.calls[0][0] };
  }

  it("falls back to the dialog pool and defaults for empty form data", () => {
    const { payload, d } = confirm({}, { pool: 8 });
    expect(payload).toEqual({
      pool: 8, stunt: 0, advancesMotivation: false, rewardKind: "motes", moteType: "peripheral",
      firstExcDice: 0, secondExcSucc: 0, charmIds: [], charmActivations: [],
      virtueChannelMode: "none", virtueChannel: null,
    });
    expect(d._resolved).toBe(true);
    expect(d.close).toHaveBeenCalled();
  });

  it("maps submitted values and resolves tiered/per-unit charm costs", () => {
    const charms = [
      { id: "a", hasTiers: false, hasPerUnit: false },
      { id: "b", hasTiers: false, hasPerUnit: true, baseMotes: 1, motesPerUnit: 2, motesMin: 1 },
      { id: "c", hasTiers: true, hasPerUnit: false },
    ];
    const { payload } = confirm({
      pool: "11", stunt: "2", stuntAdvancesMotivation: true, stuntRewardKind: "willpower",
      moteType: "personal", firstExcDice: "3", secondExcSucc: "1",
      "charm-a": true, "charm-b": true, "charm-units-b": "4", "charm-c": true, "charm-tier-c": "5",
      virtueChannelMode: "dice", virtueChannel: "valor",
    }, { pool: 4 }, charms);
    expect(payload).toMatchObject({
      pool: 11, stunt: 2, advancesMotivation: true, rewardKind: "willpower", moteType: "personal",
      firstExcDice: 3, secondExcSucc: 1, charmIds: ["a", "b", "c"],
      virtueChannelMode: "dice", virtueChannel: "valor",
    });
    expect(payload.charmActivations).toEqual([
      { id: "a", motesOverride: undefined },
      { id: "b", motesOverride: 1 + 2 * 4 },
      { id: "c", motesOverride: 5 },
    ]);
  });

  it("virtue channel is null outside dice mode", () => {
    const { payload } = confirm({ virtueChannelMode: "none", virtueChannel: "valor" });
    expect(payload.virtueChannel).toBeNull();
  });
});

describe("AttackDialog specialty chips", () => {
  const specs = [{ name: "Swords", value: 1 }, { name: "Axes", value: 2 }];
  function chipSetup() {
    const chips = specs.map((s, i) => fakeEl({ dataset: { index: String(i) }, setAttribute() {} }));
    const input = fakeEl({ value: "" });
    const pool = fakeEl({ value: "5" });
    const show = fakeEl({ textContent: "5d10" });
    const container = fakeEl({ children: chips });
    const { d } = renderSetup({ pool: 5, basePool: 5, specialties: specs }, {
      map: { "[name='specialty']": input, ".roll-specialty-chips": container, "[name='pool']": pool, ".pool-display": show },
    });
    d._onRender({}, {});
    const click = i => container.fire("click", { target: { closest: () => chips[i] } });
    return { d, chips, input, pool, show, click };
  }

  it("picking a chip activates it and raises the displayed and hidden pool", () => {
    const { chips, input, pool, show, click } = chipSetup();
    click(1);
    expect(input.value).toBe("1");
    expect(chips[1].classList.contains("is-active")).toBe(true);
    expect(chips[0].classList.contains("is-active")).toBe(false);
    expect(show.textContent).toBe("7d10");
    expect(pool.value).toBe(7);
  });

  it("switching picks one chip only; clicking the active chip clears it", () => {
    const { chips, input, pool, show, click } = chipSetup();
    click(0); click(1);
    expect(chips[0].classList.contains("is-active")).toBe(false);
    expect(input.value).toBe("1");
    click(1);
    expect(input.value).toBe("");
    expect(chips[1].classList.contains("is-active")).toBe(false);
    expect(show.textContent).toBe("5d10");
    expect(pool.value).toBe(5);
  });

  it("ignores clicks that miss a chip and renders without the chip elements", () => {
    const { d } = renderSetup({ specialties: specs });
    expect(() => d._onRender({}, {})).not.toThrow();
    const { input, click } = chipSetup();
    const container = fakeEl();
    container.fire("click", { target: { closest: () => null } });
    expect(input.value).toBe("");
  });

  it("confirm reports the picked specialty, null when cleared, and omits the key when none were offered", () => {
    const run = (data, options) => {
      const { d, resolve } = make(options);
      d.element = { querySelector: () => ({}) };
      restore = mockFormData(data);
      actions.confirmAttack.call(d, {}, {});
      return resolve.mock.calls[0][0];
    };
    expect(run({ specialty: "1" }, { specialties: specs }).specialty).toEqual({ name: "Axes", value: 2 });
    expect(run({ specialty: "" }, { specialties: specs }).specialty).toBeNull();
    expect(run({ specialty: "9" }, { specialties: specs }).specialty).toBeNull();
    expect("specialty" in run({ specialty: "0" }, {})).toBe(false);
  });
});

describe("AttackDialog close / prompt", () => {
  it("_onClose resolves null only when unresolved", () => {
    const a = make(); a.d._onClose({});
    expect(a.resolve).toHaveBeenCalledWith(null);
    const b = make(); b.d._resolved = true; b.d._onClose({});
    expect(b.resolve).not.toHaveBeenCalled();
  });

  it("prompt returns a promise", () => {
    expect(AttackDialog.prompt({})).toBeInstanceOf(Promise);
  });
});
