import { vi, describe, it, expect, afterEach } from "vitest";
import { RollDialog, parseMentalInfluenceSelections } from "../../module/rolls/roll-dialog.mjs";
import { fakeEl, fakeRoot, mockFormData } from "../_helpers/fake-dom.mjs";

const actions = RollDialog.DEFAULT_OPTIONS.actions;

let restore;
afterEach(() => { restore?.(); restore = null; });

function pipTrack(values) {
  const pips = values.map(v => fakeEl({ dataset: { value: String(v) }, disabled: false }));
  const track = fakeEl({ querySelectorAll: () => pips });
  track.pips = pips;
  return track;
}

function make(options = {}) {
  const resolve = vi.fn();
  const d = new RollDialog(options, resolve);
  d.close = vi.fn(); d.render = vi.fn();
  return { d, resolve };
}

// ── parseMentalInfluenceSelections ───────────────────────────────────────────

describe("parseMentalInfluenceSelections", () => {
  const effects = [
    { id: "e1", keyword: "Emotion", penaltyMinor: 2 },
    { id: "e2", keyword: "Emotion" },
    { id: "c1", keyword: "Compel", wpCostPerResist: 3 },
    { id: "s1", keyword: "Servitude" },
  ];

  it("sums Emotion penalties (default 1) and Compel/Servitude resist costs", () => {
    const out = parseMentalInfluenceSelections({
      "mi-Emotion-e1": true, "mi-Emotion-e2": true, "mi-Compel-c1": true, "mi-Servitude-s1": true,
    }, effects);
    expect(out).toEqual({ mentalInfluencePenalty: 3, wpToResist: 4, resistedEffectIds: ["c1", "s1"] });
  });

  it("ignores unchecked, unrelated, unknown and keyword-mismatched entries", () => {
    const out = parseMentalInfluenceSelections({
      "mi-Emotion-e1": false, pool: "3", "mi-Emotion-zzz": true, "mi-Compel-e1": true,
    }, effects);
    expect(out).toEqual({ mentalInfluencePenalty: 0, wpToResist: 0, resistedEffectIds: [] });
  });

  it("handles ids containing hyphens and missing inputs", () => {
    const out = parseMentalInfluenceSelections({ "mi-Compel-a-b-c": true }, [{ id: "a-b-c", keyword: "Compel" }]);
    expect(out.resistedEffectIds).toEqual(["a-b-c"]);
    expect(parseMentalInfluenceSelections(undefined, undefined))
      .toEqual({ mentalInfluencePenalty: 0, wpToResist: 0, resistedEffectIds: [] });
  });
});

// ── _onRender ────────────────────────────────────────────────────────────────

function renderSetup(options = {}, over = {}) {
  const { d } = make(options);
  const els = {
    attr: fakeEl({ value: "strength" }), pool: fakeEl({ value: "0" }), specialty: fakeEl({ value: "" }),
    moteCost: fakeEl({ value: "0" }), stunt: fakeEl({ value: "0" }),
    first: fakeEl({ value: "0" }), second: fakeEl({ value: "0" }), third: fakeEl({ checked: false, disabled: false }),
    total: fakeEl(), firstTrack: pipTrack([1, 2, 3, 4]), secondTrack: pipTrack([1, 2]),
    motivRow: fakeEl(), rewardRow: fakeEl(),
    firstSec: fakeEl(), secondSec: fakeEl(), thirdSec: fakeEl(), virtueRow: fakeEl(),
    ...over,
  };
  const modeRadios = over.modeRadios ?? [];
  d.element = fakeRoot({
    "[name='attribute']": els.attr, "[name='pool']": els.pool, "[name='specialty']": els.specialty,
    "[name='moteCost']": els.moteCost, "[name='stunt']": els.stunt,
    "[name='firstExcDice']": els.first, "[name='secondExcSucc']": els.second, "[name='useThirdExc']": els.third,
    ".exc-total-cost": els.total,
    ".exc-pip-track[data-exc='first']": els.firstTrack, ".exc-pip-track[data-exc='second']": els.secondTrack,
    ".stunt-motivation-row": els.motivRow, ".stunt-reward-pref-row": els.rewardRow,
    ".exc-first-section": els.firstSec, ".exc-second-section": els.secondSec, ".exc-third-section": els.thirdSec,
    ".virtue-select-row": els.virtueRow,
    "[name='virtueChannelMode']:checked": over.checkedMode ?? null,
  }, { "[name='virtueChannelMode']": modeRadios });
  return { d, els };
}

describe("RollDialog._onRender stunt and cost", () => {
  it("stunt selector toggles sub-rows", () => {
    const { d, els } = renderSetup();
    d._onRender({}, {});
    expect(els.motivRow.style.display).toBe("none");
    els.stunt.value = "2"; els.stunt.fire("change");
    expect(els.motivRow.style.display).toBe("");
    expect(els.rewardRow.style.display).toBe("");
    els.stunt.value = "1"; els.stunt.fire("change");
    expect(els.rewardRow.style.display).toBe("none");
  });

  it("Essence Flow raises the first-excellency cap by the stunt rating", () => {
    const { d, els } = renderSetup({ firstExcMax: 2, secondExcMax: 1, essenceFlowActive: true });
    d._onRender({}, {});
    // cap 2 -> pips 3,4 disabled
    expect(els.firstTrack.pips.map(p => p.disabled)).toEqual([false, false, true, true]);
    els.stunt.value = "2"; els.stunt.fire("change");
    expect(els.firstTrack.pips.map(p => p.disabled)).toEqual([false, false, false, false]);
  });

  it("total cost sums base, first (per die), second (per success) and third excellency", () => {
    const { d, els } = renderSetup({ firstExcMax: 6, secondExcMax: 3, firstExcCostPerDie: 2, secondExcCostPerSucc: 3 });
    els.moteCost.value = "5"; els.first.value = "2"; els.second.value = "1";
    d._onRender({}, {});
    // firstAllowed = 6 - 2 = 4 (ok), secondAllowed = min(3, floor((6-2)/2)=2) = 2 (ok)
    expect(els.total.textContent).toBe("12 m");
    els.moteCost.value = "1"; els.moteCost.fire("input");
    expect(els.total.textContent).toBe(1 + 4 + 3 + " m");
  });

  it("third excellency check zeroes first/second, adds 4 and disables the pips", () => {
    const { d, els } = renderSetup({ firstExcMax: 6, secondExcMax: 3 });
    els.first.value = "2"; els.second.value = "1";
    d._onRender({}, {});
    expect(els.third.disabled).toBe(true);
    els.first.value = "0"; els.second.value = "0";
    els.third.checked = true; els.third.fire("change");
    expect(els.first.value).toBe("0");
    expect(els.second.value).toBe("0");
    expect(els.total.textContent).toBe("4 m");
    expect(els.firstTrack.pips.every(p => p.disabled)).toBe(true);
    expect(els.third.disabled).toBe(false);
  });

  it("checking the third excellency resets previously chosen dice", () => {
    const { d, els } = renderSetup({ firstExcMax: 6, secondExcMax: 3 });
    d._onRender({}, {});
    els.first.value = "3"; els.third.checked = true; els.third.fire("change");
    expect(els.first.value).toBe("0");
  });

  it("clamps over-cap hidden values", () => {
    const { d, els } = renderSetup({ firstExcMax: 3, secondExcMax: 1 });
    els.first.value = "9"; els.second.value = "7";
    d._onRender({}, {});
    expect(Number(els.first.value)).toBe(0);
    expect(Number(els.second.value)).toBe(0);
  });

  it("pip clicks toggle first and second values", () => {
    const { d, els } = renderSetup({ firstExcMax: 6, secondExcMax: 3 });
    d._onRender({}, {});
    const pip = v => ({ target: { closest: () => ({ dataset: { value: String(v) } }) } });
    els.firstTrack.fire("click", pip(3));
    expect(els.first.value).toBe(3);
    expect(els.total.textContent).toBe("3 m");
    els.firstTrack.fire("click", pip(3));
    expect(els.first.value).toBe(0);
    els.secondTrack.fire("click", pip(2));
    expect(els.second.value).toBe(2);
    expect(els.total.textContent).toBe("4 m");
    els.secondTrack.fire("click", pip(2));
    expect(els.second.value).toBe(0);
    els.firstTrack.fire("click", { target: { closest: () => null } });
    els.secondTrack.fire("click", { target: { closest: () => null } });
    expect(els.first.value).toBe(0);
  });

  it("skips the total when no total element exists and tolerates missing controls", () => {
    const { d } = make();
    d.element = fakeRoot();
    expect(() => d._onRender({}, {})).not.toThrow();
  });
});

describe("RollDialog._onRender pool updates", () => {
  const base = {
    attributeValues: { strength: 3, dexterity: 2 }, abilityValue: 4,
    specialties: [{ name: "Sprint", value: 2 }, { name: "Plain" }],
    poolPenaltyByAttr: { dexterity: -1 },
  };

  it("pool = attribute + ability + specialty + external penalty, floored at 0", () => {
    const { d, els } = renderSetup(base);
    d._onRender({}, {});
    els.attr.value = "dexterity"; els.attr.fire("change");
    expect(els.pool.value).toBe(2 + 4 - 1);
    els.specialty.value = "0"; els.specialty.fire("change");
    expect(els.pool.value).toBe(2 + 4 + 2 - 1);
    els.specialty.value = "1"; els.specialty.fire("change");
    expect(els.pool.value).toBe(2 + 4 + 1 - 1);   // missing value defaults to 1
    els.specialty.value = "9"; els.specialty.fire("change");
    expect(els.pool.value).toBe(5);
    els.attr.value = "unknown"; els.attr.fire("change");
    expect(els.pool.value).toBe(4);
  });

  it("floors the pool at zero", () => {
    const { d, els } = renderSetup({ attributeValues: { strength: 1 }, abilityValue: 0, poolPenaltyByAttr: { strength: -5 } });
    d._onRender({}, {});
    els.attr.fire("change");
    expect(els.pool.value).toBe(0);
  });

  it("attribute-based exalts swap section visibility, caps and reset dice", () => {
    const { d, els } = renderSetup({
      ...base, isAttrBased: true,
      excellencyPerAttr: { strength: { first: true, second: false, third: true }, dexterity: {} },
      firstExcMaxPerAttr: { strength: 3 }, secondExcMaxPerAttr: { strength: 2 },
    });
    els.first.value = "2";
    d._onRender({}, {});
    els.attr.value = "strength"; els.attr.fire("change");
    expect(els.firstSec.style.display).toBe("");
    expect(els.secondSec.style.display).toBe("none");
    expect(els.thirdSec.style.display).toBe("");
    expect(els.firstTrack.pips.map(p => p.disabled)).toEqual([false, false, false, true]);
    els.attr.value = "dexterity"; els.attr.fire("change");
    expect(els.firstSec.style.display).toBe("none");
    expect(els.firstTrack.pips.every(p => p.disabled)).toBe(true);
    expect(els.first.value).toBe(0);
    expect(els.second.value).toBe(0);
  });

  it("without an attribute select, updatePool is a no-op", () => {
    const { d, els } = renderSetup(base);
    d.element = fakeRoot({ "[name='pool']": els.pool }, {});
    expect(() => d._onRender({}, {})).not.toThrow();
  });
});

describe("RollDialog._onRender virtue channel", () => {
  it("shows the virtue select only in dice mode", () => {
    const radio = fakeEl();
    const checked = { value: "dice" };
    const { d, els } = renderSetup({}, { modeRadios: [radio], checkedMode: checked });
    d._onRender({}, {});
    expect(els.virtueRow.style.display).toBe("");
    checked.value = "none"; radio.fire("change");
    expect(els.virtueRow.style.display).toBe("none");
  });

  it("defaults to none when no radio is checked", () => {
    const { d, els } = renderSetup();
    d._onRender({}, {});
    expect(els.virtueRow.style.display).toBe("none");
  });
});

// ── confirmRoll ──────────────────────────────────────────────────────────────

function confirm(data, options = {}) {
  const { d, resolve } = make(options);
  d.element = { querySelector: () => ({}) };
  restore = mockFormData(data);
  actions.confirmRoll.call(d, {}, {});
  return { d, resolve, payload: resolve.mock.calls[0][0] };
}

describe("RollDialog confirmRoll", () => {
  it("falls back to dialog defaults for empty form data", () => {
    const { payload, d } = confirm({}, { pool: 6, attribute: "wits", flavor: "F" });
    expect(payload).toMatchObject({
      pool: 6, attribute: "wits", flavor: "F", stunt: 0, advancesMotivation: false, rewardKind: "motes",
      moteCost: 0, moteType: "peripheral", specialty: null, firstExcDice: 0, secondExcSucc: 0,
      useThirdExc: false, virtueChannelMode: "none", virtueChannel: null,
      mentalInfluencePenalty: 0, wpToResist: 0, resistedEffectIds: [],
    });
    expect(d._resolved).toBe(true);
    expect(d.close).toHaveBeenCalled();
  });

  it("maps submitted values, the chosen specialty and mental influence", () => {
    const { payload } = confirm({
      pool: "9", attribute: "dexterity", flavor: "X", stunt: "2", stuntAdvancesMotivation: true,
      stuntRewardKind: "willpower", moteCost: "3", moteType: "personal", specialty: "1",
      firstExcDice: "2", secondExcSucc: "1", useThirdExc: true,
      virtueChannelMode: "dice", virtueChannel: "valor",
      "mi-Emotion-e1": true, "mi-Compel-c1": true,
    }, {
      specialties: [{ name: "a" }, { name: "b" }],
      mentalInfluenceEffects: [{ id: "e1", keyword: "Emotion", penaltyMinor: 2 }, { id: "c1", keyword: "Compel", wpCostPerResist: 2 }],
    });
    expect(payload).toMatchObject({
      pool: 9, attribute: "dexterity", flavor: "X", stunt: 2, advancesMotivation: true, rewardKind: "willpower",
      moteCost: 3, moteType: "personal", specialty: { name: "b" }, firstExcDice: 2, secondExcSucc: 1,
      useThirdExc: true, virtueChannelMode: "dice", virtueChannel: "valor",
      mentalInfluencePenalty: 2, wpToResist: 2, resistedEffectIds: ["c1"],
    });
  });

  it("virtueChannel is null outside dice mode and an out-of-range specialty is null", () => {
    const { payload } = confirm({ virtueChannelMode: "none", virtueChannel: "valor", specialty: "5" }, { specialties: [{ name: "a" }] });
    expect(payload.virtueChannel).toBeNull();
    expect(payload.specialty).toBeNull();
  });

  it("dice mode without a virtue yields null", () => {
    const { payload } = confirm({ virtueChannelMode: "dice" });
    expect(payload.virtueChannel).toBeNull();
  });
});

// ── _prepareContext virtue choices ───────────────────────────────────────────

describe("RollDialog._prepareContext virtueChoices", () => {
  it("maps virtues to labelled choices and drops rating 0", async () => {
    const { d } = make({ virtues: { valor: { current: 2, value: 3 }, temperance: { value: 0 }, conviction: { value: 1 } } });
    const ctx = await d._prepareContext({});
    expect(ctx.virtueChoices).toEqual([
      { key: "valor", label: "EX2E.VirtueValor", current: 2, rating: 3 },
      { key: "conviction", label: "EX2E.VirtueConviction", current: 0, rating: 1 },
    ]);
  });
});
