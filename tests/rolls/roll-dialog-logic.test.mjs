import { vi, describe, it, expect, afterEach } from "vitest";
import { RollDialog, parseMentalInfluenceSelections, buildPoolLine } from "../../module/rolls/roll-dialog.mjs";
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
    ability: null, flavor: null, poolLine: null, rideNotice: null, specGroup: null, specChips: null,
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
    "[name='ability']": els.ability, "[name='flavor']": els.flavor,
    ".roll-pool-line": els.poolLine, ".roll-ride-notice": els.rideNotice, ".roll-specialty-group": els.specGroup,
    ".roll-specialty-chips": els.specChips,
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

function chip(i) {
  const c = fakeEl({ dataset: { index: String(i) } });
  c.attrs = {}; c.setAttribute = (k, v) => { c.attrs[k] = v; };
  return c;
}
function chipBox(chips) {
  const box = fakeEl({ children: chips, ownerDocument: { createElement: () => chip(-1) } });
  box.replaceChildren = vi.fn((...next) => { box.children = next; });
  return box;
}

describe("RollDialog._onRender pool updates", () => {
  const base = {
    attributeValues: { strength: 3, dexterity: 2 }, abilityValue: 4,
    specialties: [{ name: "Sprint", value: 2 }, { name: "Plain" }],
    poolPenaltyByAttr: { dexterity: -1 },
  };

  it("pool = attribute + ability + specialty + external penalty, floored at 0", () => {
    const specChips = chipBox([]);
    const { d, els } = renderSetup(base, { specChips });
    const pick = n => specChips.fire("click", { target: { closest: () => chip(n) } });
    d._onRender({}, {});
    els.attr.value = "dexterity"; els.attr.fire("change");
    expect(els.pool.value).toBe(2 + 4 - 1);
    pick(0);
    expect(els.pool.value).toBe(2 + 4 + 2 - 1);
    pick(1);
    expect(els.pool.value).toBe(2 + 4 + 1 - 1);   // missing value defaults to 1
    pick(9);
    expect(els.pool.value).toBe(5);
    els.attr.value = "unknown"; els.attr.fire("change");
    expect(els.pool.value).toBe(4);
  });

  it("chip click selects one specialty, switches, and clears on a second click", () => {
    const chips = [0, 1].map(i => chip(i));
    const specChips = chipBox(chips);
    const { d, els } = renderSetup(base, { specChips });
    d._onRender({}, {});
    els.attr.value = "dexterity"; els.attr.fire("change");
    specChips.fire("click", { target: { closest: () => chips[0] } });
    expect(els.specialty.value).toBe("0");
    expect(chips[0].classList.contains("is-active")).toBe(true);
    expect(chips[0].attrs["aria-pressed"]).toBe("true");
    expect(els.pool.value).toBe(2 + 4 + 2 - 1);
    specChips.fire("click", { target: { closest: () => chips[1] } });
    expect(els.specialty.value).toBe("1");
    expect(chips[0].classList.contains("is-active")).toBe(false);
    expect(chips[0].attrs["aria-pressed"]).toBe("false");
    expect(els.pool.value).toBe(2 + 4 + 1 - 1);
    specChips.fire("click", { target: { closest: () => chips[1] } });
    expect(els.specialty.value).toBe("");
    expect(els.pool.value).toBe(2 + 4 - 1);
    specChips.fire("click", { target: { closest: () => null } });
    expect(els.specialty.value).toBe("");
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

// ── ability dropdown, pool line, Ride notice ───────────────────────────────────

const i18nStub = { localize: k => k, format: (k, d) => k + "|" + d.parts + "|" + d.total + "|" + d.unit };

describe("buildPoolLine", () => {
  it("omits zero specialty/perception/penalty parts", () => {
    expect(buildPoolLine({ attrLabel: "Dex", attrValue: 3, abilityLabel: "Melee", abilityValue: 5, total: 8 }, i18nStub))
      .toBe("EX2E.RollPoolLine|Dex 3 + Melee 5|8|EX2E.Dice");
  });
  it("includes specialty, perception bonus and a signed penalty; singular die", () => {
    const out = buildPoolLine({ attrLabel: "Per", attrValue: 3, perceptionBonus: 1, abilityLabel: "Awareness", abilityValue: 2,
      specBonus: 1, penalty: -2, total: 1 }, i18nStub);
    expect(out).toBe("EX2E.RollPoolLine|Per 3 + EX2E.RollPerceptionBonus 1 + Awareness 2 + EX2E.Specialty 1 - 2 (EX2E.RollPoolPenalty)|1|EX2E.Die");
  });
});

describe("RollDialog ability support", () => {
  const specChipsBox = () => chipBox([]);
  const basis = {
    melee: { abilityLabel: "Melee", abilityValue: 5, abilityRaw: 5, rideCapped: false, rideVal: 0,
      specialties: [{ name: "Swords", value: 2 }], poolPenaltyByAttr: { dexterity: -1 },
      excellency: { first: true, second: false, third: false }, firstExcMax: 8, secondExcMax: 4,
      essenceFlowActive: false, masteryDiscount: 0, defaultFlavor: "dexterity + melee" },
    ride: { abilityLabel: "Ride", abilityValue: 1, abilityRaw: 1, rideCapped: false, rideVal: 1,
      specialties: [], poolPenaltyByAttr: {}, excellency: { first: false, second: true, third: true },
      firstExcMax: 4, secondExcMax: 2, essenceFlowActive: false, masteryDiscount: 1, defaultFlavor: "dexterity + ride" },
    war: { abilityLabel: "War", abilityValue: 1, abilityRaw: 4, rideCapped: true, rideVal: 1,
      specialties: [], poolPenaltyByAttr: {}, excellency: { first: true, second: false, third: false },
      firstExcMax: 4, secondExcMax: 2, essenceFlowActive: false, masteryDiscount: 0, defaultFlavor: "dexterity + war" },
  };
  const opts = (o = {}) => ({
    attribute: "dexterity", attributeChoices: [{ value: "dexterity", label: "Dexterity" }],
    attributeValues: { dexterity: 3 }, abilityValue: 5, abilityLabel: "Melee", abilityRaw: 5, pool: 8,
    flavor: "dexterity + melee", ability: "melee", basisByAbility: basis,
    abilityChoices: [{ value: "melee", label: "Melee" }, { value: "ride", label: "Ride" }, { value: "war", label: "War" }],
    firstExcMax: 8, secondExcMax: 4, excellency: basis.melee.excellency,
    poolPenaltyByAttr: { dexterity: -1 }, specialties: basis.melee.specialties, ...o,
  });
  const mk = (o, over = {}) => renderSetup(o, {
    ability: fakeEl({ value: "melee" }), flavor: fakeEl({ value: "dexterity + melee" }),
    poolLine: fakeEl(), rideNotice: fakeEl({ hidden: true }), specGroup: fakeEl(), specChips: specChipsBox(), specialty: fakeEl({ value: "" }),
    attr: fakeEl({ value: "dexterity" }), ...over,
  });

  it("locked mode (no select): pool line shown, Ride notice hidden", () => {
    const { d, els } = mk(opts({ abilityChoices: [], basisByAbility: {} }), { ability: null });
    els.pool.value = "8";
    d._onRender({}, {});
    expect(els.poolLine.textContent).toContain("Dexterity 3 + Melee 5");
    expect(els.rideNotice.hidden).toBe(true);
  });

  it("locked mode shows the Ride notice when capped", () => {
    const { d, els } = mk(opts({ abilityChoices: [], rideCapped: true, rideVal: 1, abilityRaw: 4, abilityLabel: "War", abilityValue: 1 }), { ability: null });
    d._onRender({}, {});
    expect(els.rideNotice.hidden).toBe(false);
    expect(els.rideNotice.textContent).toContain("EX2E.RollRideNotice");
    expect(els.rideNotice.textContent).toContain('"raw":4');
  });

  it("switching ability swaps pool, specialties, caps, sections and Ride notice", () => {
    const { d, els } = mk(opts());
    els.first.value = "2";
    d._onRender({}, {});
    els.ability.value = "war"; els.ability.fire("change");
    expect(d._data.abilityValue).toBe(1);
    expect(els.pool.value).toBe(3 + 1);
    expect(els.rideNotice.hidden).toBe(false);
    expect(els.first.value).toBe(0);
    expect(els.specGroup.style.display).toBe("none");
    els.ability.value = "melee"; els.ability.fire("change");
    expect(els.pool.value).toBe(3 + 5 - 1);
    expect(els.rideNotice.hidden).toBe(true);
    expect(els.specGroup.style.display).toBe("");
    expect(els.specChips.children.map(c => c.dataset.index)).toEqual(["0"]);
    expect(els.specChips.children[0].textContent).toBe("Swords +2");
    expect(els.specChips.children[0].attrs["aria-pressed"]).toBe("false");
    els.specChips.fire("click", { target: { closest: () => els.specChips.children[0] } });
    expect(els.pool.value).toBe(3 + 5 + 2 - 1);
    expect(els.poolLine.textContent).toContain("EX2E.Specialty 2");
  });

  it("switching ability swaps Excellency section visibility and caps", () => {
    const { d, els } = mk(opts());
    d._onRender({}, {});
    els.ability.value = "ride"; els.ability.fire("change");
    expect(els.firstSec.style.display).toBe("none");
    expect(els.secondSec.style.display).toBe("");
    expect(els.thirdSec.style.display).toBe("");
    expect(els.firstTrack.pips.map(p => p.disabled)).toEqual([false, false, false, false]);
    expect(els.secondTrack.pips.map(p => p.disabled)).toEqual([false, false]);
    expect(d._data.masteryDiscount).toBe(1);
  });

  it("flavor follows the ability until the user edits it", () => {
    const a = mk(opts());
    a.d._onRender({}, {});
    a.els.ability.value = "ride"; a.els.ability.fire("change");
    expect(a.els.flavor.value).toBe("dexterity + ride");
    a.els.ability.value = "war"; a.els.ability.fire("change");
    expect(a.els.flavor.value).toBe("dexterity + war");
    const b = mk(opts());
    b.d._onRender({}, {});
    b.els.flavor.value = "My own"; b.els.flavor.fire("input");
    b.els.ability.value = "ride"; b.els.ability.fire("change");
    expect(b.els.flavor.value).toBe("My own");
  });

  it("flavor is kept when it no longer equals the previous default", () => {
    const { d, els } = mk(opts());
    d._onRender({}, {});
    els.flavor.value = "Changed without input event";
    els.ability.value = "ride"; els.ability.fire("change");
    expect(els.flavor.value).toBe("Changed without input event");
  });

  it("switching ability clears the selected specialty", () => {
    const { d, els } = mk(opts());
    d._onRender({}, {});
    els.ability.value = "war"; els.ability.fire("change");
    els.ability.value = "melee"; els.ability.fire("change");
    els.specChips.fire("click", { target: { closest: () => els.specChips.children[0] } });
    expect(els.specialty.value).toBe("0");
    els.ability.value = "ride"; els.ability.fire("change");
    expect(els.specialty.value).toBe("");
    expect(els.pool.value).toBe(3 + 1);
  });

  it("Enter in the description input rolls once and blocks the native submit", () => {
    const { d, els } = mk(opts());
    const { resolve } = { resolve: d._resolve };
    const q = d.element.querySelector;
    d.element.querySelector = sel => (sel === "form" ? {} : q(sel));
    d._onRender({}, {});
    const pd = vi.fn();
    const restoreFd = mockFormData({});
    els.flavor.fire("keydown", { key: "a", preventDefault: pd });
    expect(pd).not.toHaveBeenCalled();
    els.flavor.fire("keydown", { key: "Enter", preventDefault: pd });
    els.flavor.fire("keydown", { key: "Enter", preventDefault: pd });
    restoreFd();
    expect(pd).toHaveBeenCalledTimes(2);
    expect(resolve).toHaveBeenCalledTimes(1);
  });

  it("unknown ability key is ignored", () => {
    const { d, els } = mk(opts());
    d._onRender({}, {});
    els.ability.value = "nope"; els.ability.fire("change");
    expect(d._data.abilityValue).toBe(5);
  });

  it("live pool includes the Perception bonus", () => {
    const { d, els } = mk(opts({ attributeValues: { dexterity: 3, perception: 2 }, perceptionBonus: 1, abilityValue: 4, poolPenaltyByAttr: null }));
    d._onRender({}, {});
    els.attr.value = "perception"; els.attr.fire("change");
    expect(els.pool.value).toBe(2 + 1 + 4);
  });

  it("total cost subtracts the mastery discount from the Excellency part, never below 0", () => {
    const { d, els } = renderSetup({ firstExcMax: 6, secondExcMax: 3, masteryDiscount: 2 });
    els.moteCost.value = "1"; els.first.value = "3";
    d._onRender({}, {});
    expect(els.total.textContent).toBe("2 m");           // 1 + (3 - 2)
    els.first.value = "1"; els.moteCost.fire("input");
    expect(els.total.textContent).toBe("1 m");           // discount exceeds Excellency cost
  });
});

describe("RollDialog confirmRoll ability", () => {
  it("returns the chosen ability only when the select exists", () => {
    const { d, resolve } = make({});
    d.element = { querySelector: () => ({ querySelector: () => ({}) }) };
    restore = mockFormData({ ability: "craft:1" });
    actions.confirmRoll.call(d, {}, {});
    expect(resolve.mock.calls[0][0].ability).toBe("craft:1");
  });

  it("leaves ability undefined when there is no select", () => {
    const { d, resolve } = make({});
    d.element = { querySelector: () => ({ querySelector: () => null }) };
    restore = mockFormData({ ability: "craft:1" });
    actions.confirmRoll.call(d, {}, {});
    expect("ability" in resolve.mock.calls[0][0]).toBe(false);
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
