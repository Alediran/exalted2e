import { vi, describe, it, expect, afterEach } from "vitest";
import { SocialAttackDialog } from "../../module/dialogs/social-attack-dialog.mjs";
import { fakeEl, fakeRoot, mockFormData } from "../_helpers/fake-dom.mjs";

const actions = SocialAttackDialog.DEFAULT_OPTIONS.actions;

function charmItem(over = {}) {
  const { system, ...rest } = over;
  return { id: "c1", name: "Charm", type: "charm",
    system: { ability: "presence", charmType: "supplemental", excellency: false, steps: [],
      charmUid: "u1", cost: { formula: "3m" }, keywords: [], ...system }, ...rest };
}

function attacker(over = {}) {
  return { id: "att", system: { exaltType: "solar",
    attributes: { charisma: { value: 4 }, appearance: { value: 3 } },
    abilities: { presence: { value: 3 } } }, items: [], ...over };
}

function defender(over = {}) {
  return { id: "def", type: "character", system: { motivation: "Old", attributes: { appearance: { value: 1 } } },
    items: [], flags: {}, ...over };
}

function make(options = {}) {
  const resolve = vi.fn();
  const d = new SocialAttackDialog(options, resolve);
  d.render = vi.fn(); d.close = vi.fn();
  return { d, resolve };
}

let restore;
afterEach(() => { restore?.(); restore = null; vi.restoreAllMocks(); });

describe("SocialAttackDialog constructor", () => {
  it("applies defaults", () => {
    const { d } = make();
    expect(d._data).toMatchObject({ attribute: "charisma", ability: "presence", intent: "build",
      stuntDice: "0", rewardKind: "motes", moteType: "peripheral", selectedComboId: null, target: null });
    expect(d._data.claims.immediateThreat).toBe(false);
  });
  it("takes the first user target actor by default", () => {
    const actor = defender();
    const prev = game.user.targets;
    game.user.targets = { first: () => ({ actor }) };
    try { expect(make().d._data.target).toBe(actor); } finally { game.user.targets = prev; }
  });
  it("stringifies stuntDice", () => {
    expect(make({ stuntDice: 2 }).d._data.stuntDice).toBe("2");
  });
});

describe("SocialAttackDialog._prepareContext", () => {
  it("clamps the appearance delta to +/-3", async () => {
    const hi = make({ attacker: attacker({ system: { attributes: { appearance: { value: 5 } } } }),
      target: defender({ system: { attributes: { appearance: { value: 0 } } } }) });
    expect((await hi.d._prepareContext({})).appearanceDelta).toBe(3);
    const low = make({ attacker: attacker({ system: { attributes: { appearance: { value: 0 } } } }),
      target: defender({ system: { attributes: { appearance: { value: 5 } } } }) });
    expect((await low.d._prepareContext({})).appearanceDelta).toBe(-3);
  });

  it("builds picker charms with tags, umi flag and cost label; computes excellency caps", async () => {
    const charms = [
      charmItem({ id: "a", name: "Umi", system: { keywords: ["Unnatural Mental Influence", "Emotion", "Other"] } }),
      charmItem({ id: "b", system: { ability: "melee" } }),
      charmItem({ id: "x", system: { excellency: true } }),
    ];
    const combos = [{ id: "k", name: "Combo", type: "combo", system: { charmUids: ["u1"] } }];
    const { d } = make({ attacker: attacker({ items: [...charms, ...combos] }), target: defender() });
    const ctx = await d._prepareContext({});
    expect(ctx.pickerCharms).toHaveLength(1);
    expect(ctx.pickerCharms[0]).toMatchObject({ id: "a", name: "Umi", costLabel: "3m",
      tagLabel: "Unnatural Mental Influence, Emotion", isUmi: true });
    expect(ctx.hasPickerCharms).toBe(true);
    expect(d._pickerCharms).toBe(ctx.pickerCharms);
    expect(ctx.eligibleCombos[0]).toMatchObject({ id: "k", charmCount: 1 });
    expect(ctx.hasEligibleCombos).toBe(true);
    expect(ctx.firstExcMax).toBe(7);
    expect(ctx.secondExcMax).toBe(4);
  });

  it("returns zero caps and no charms without an attacker", async () => {
    const { d } = make({ target: defender() });
    const ctx = await d._prepareContext({});
    expect(ctx).toMatchObject({ firstExcMax: 0, secondExcMax: 0, hasPickerCharms: false, hasEligibleCombos: false });
  });

  it("detects an active motivation-break campaign and locks the target", async () => {
    const def = defender({ flags: { exalted2e: { motivationBreaks: { att: { status: "active", targetMotivation: "New", attemptCount: 2 } } } } });
    const { d } = make({ attacker: attacker(), target: def, intent: "break-motivation", targetMotivation: "typed" });
    const ctx = await d._prepareContext({});
    expect(ctx).toMatchObject({ isBreakIntent: true, campaignInProgress: true, campaignTargetReadOnly: true, effectiveTargetMotivation: "New" });
    expect(ctx.campaignProgressLabel).toContain("EX2E.MotivationBreakCampaignInProgress");
    expect(ctx.campaignProgressLabel).toContain('"count":2');
  });

  it("uses typed motivation when no active campaign", async () => {
    const { d } = make({ attacker: attacker(), target: defender(), intent: "break-motivation", targetMotivation: "typed" });
    const ctx = await d._prepareContext({});
    expect(ctx).toMatchObject({ campaignInProgress: false, effectiveTargetMotivation: "typed", campaignProgressLabel: "" });
  });

  it("lists defender intimacies sorted with defaults and flags character defenders", async () => {
    const def = defender({ items: [
      { id: "i2", type: "intimacy", name: "Zeta", system: {} },
      { id: "i1", type: "intimacy", name: "Alpha", system: { positive: false, intensity: "major", strength: 3 } },
      { id: "w", type: "weapon", name: "Sword", system: {} },
    ] });
    const ctx = await make({ target: def }).d._prepareContext({});
    expect(ctx.defenderIntimacies).toEqual([
      { id: "i1", name: "Alpha", positive: false, intensity: "major", strength: 3 },
      { id: "i2", name: "Zeta", positive: true, intensity: "minor", strength: 0 },
    ]);
    expect(ctx.defenderHasVirtues).toBe(true);
    const npc = await make({ target: defender({ type: "npc" }) }).d._prepareContext({});
    expect(npc.defenderHasMotivation).toBe(false);
    expect(npc.stuntChoices[3]).toBe("EX2E.Stunt3");
  });
});

// ── _onRender ────────────────────────────────────────────────────────────────

function pipTrack(values) {
  const pips = values.map(v => fakeEl({ dataset: { value: String(v) }, disabled: false }));
  const track = fakeEl({ querySelectorAll: () => pips });
  track.pips = pips;
  return track;
}

function renderSetup(opts = {}) {
  const { d } = make(opts.options ?? {});
  const els = {
    firstTrack: pipTrack([1, 2, 3]), secondTrack: pipTrack([1, 2]),
    first: fakeEl({ value: "0" }), second: fakeEl({ value: "0" }), total: fakeEl(),
    umi: fakeEl(), hint: fakeEl(), picker: fakeEl(),
    attr: fakeEl(), ability: fakeEl(), intent: fakeEl(), supp: fakeEl(), opp: fakeEl(),
    motiv: fakeEl(), adv: fakeEl(), stunt: fakeEl({ value: "0" }),
    motivRow: fakeEl(), rewardRow: fakeEl(),
  };
  d.element = fakeRoot({
    ".exc-pip-track[data-exc='first']": els.firstTrack,
    ".exc-pip-track[data-exc='second']": els.secondTrack,
    "[name='firstExcDice']": els.first, "[name='secondExcSucc']": els.second,
    ".exc-total-cost": els.total,
    "[name='unnaturalInfluence']": els.umi, ".umi-charm-driven-hint": els.hint,
    ".attack-charm-picker": els.picker,
    "[name='attribute']": els.attr, "[name='ability']": els.ability, "[name='intent']": els.intent,
    "[name='supportingIntimacyId']": els.supp, "[name='opposingIntimacyId']": els.opp,
    "[name='targetMotivation']": els.motiv, "[name='stuntAdvancesMotivation']": els.adv,
    "[name='stuntDice']": els.stunt, ".stunt-motivation-row": els.motivRow, ".stunt-reward-pref-row": els.rewardRow,
    "[name='selectedComboId']:checked": opts.checked ?? null,
  }, {
    ".attack-charm-picker input[type='checkbox']": opts.pickerInputs ?? [],
    "[name='stuntRewardKind']": opts.rewardRadios ?? [],
    "[name='selectedComboId']": opts.radios ?? [],
  });
  return { d, els };
}

const CAPS0 = { firstExcMax: 0, secondExcMax: 0 };

describe("SocialAttackDialog._onRender", () => {
  it("renders pip state and total from the hidden values", () => {
    const { d, els } = renderSetup();
    els.first.value = "1"; els.second.value = "1";
    d._onRender({ firstExcMax: 5, secondExcMax: 3 }, {});
    // firstAllowed = 5-2 = 3 ; secondAllowed = min(3, floor((5-1)/2)) = 2
    expect(els.total.textContent).toBe(1 + 2);
    expect(els.firstTrack.pips.map(p => p.disabled)).toEqual([false, false, false]);
    expect(els.secondTrack.pips.map(p => p.disabled)).toEqual([false, false]);
    expect(els.firstTrack.pips[0].classList.contains("is-filled")).toBe(true);
  });

  it("clamps hidden values above the allowed budget", () => {
    const { d, els } = renderSetup();
    els.first.value = "9";
    d._onRender({ firstExcMax: 3, secondExcMax: 1 }, {});
    expect(els.first.value).toBe(3);
    const r = renderSetup();
    r.els.second.value = "4";
    r.d._onRender({ firstExcMax: 3, secondExcMax: 1 }, {});
    expect(r.els.second.value).toBe(1);
  });

  it("pip clicks toggle values and recompute total; non-pip clicks are ignored", () => {
    const { d, els } = renderSetup();
    d._onRender({ firstExcMax: 6, secondExcMax: 3 }, {});
    const pip = v => ({ target: { closest: () => ({ dataset: { value: String(v) } }) } });
    els.firstTrack.fire("click", pip(2));
    expect(els.first.value).toBe(2);
    expect(els.total.textContent).toBe(2);
    els.firstTrack.fire("click", pip(2));
    expect(els.first.value).toBe(0);
    els.secondTrack.fire("click", pip(2));
    expect(els.second.value).toBe(2);
    expect(els.total.textContent).toBe(4);
    els.secondTrack.fire("click", pip(2));
    expect(els.second.value).toBe(0);
    els.firstTrack.fire("click", { target: { closest: () => null } });
    els.secondTrack.fire("click", { target: { closest: () => null } });
    expect(els.first.value).toBe(0);
  });

  it("locks the UMI checkbox when a UMI charm is picked", () => {
    const umiPick = fakeEl({ checked: true, dataset: { umi: "true" } });
    const plain = fakeEl({ checked: false, dataset: {} });
    const { d, els } = renderSetup({ pickerInputs: [plain, umiPick] });
    d._onRender(CAPS0, {});
    expect(els.umi.checked).toBe(true);
    expect(els.umi.disabled).toBe(true);
    expect(els.hint.style.display).toBe("");
    umiPick.checked = false;
    umiPick.fire("change");
    expect(els.umi.disabled).toBe(false);
    expect(els.hint.style.display).toBe("none");
  });

  it("ignores checked non-UMI charms for the lock", () => {
    const pick = fakeEl({ checked: true, dataset: { umi: "false" } });
    const { d, els } = renderSetup({ pickerInputs: [pick] });
    d._onRender(CAPS0, {});
    expect(els.umi.disabled).toBe(false);
  });

  it("selector changes update _data and re-render", () => {
    const { d, els } = renderSetup();
    d._onRender(CAPS0, {});
    els.attr.fire("change", { target: { value: "manipulation" } });
    els.ability.fire("change", { target: { value: "performance" } });
    els.intent.fire("change", { target: { value: "erode" } });
    expect(d._data).toMatchObject({ attribute: "manipulation", ability: "performance", intent: "erode" });
    expect(d.render).toHaveBeenCalledTimes(3);
  });

  it("mirrors intimacy, motivation and stunt fields into _data", () => {
    const rr = fakeEl();
    const { d, els } = renderSetup({ rewardRadios: [rr] });
    d._onRender(CAPS0, {});
    els.supp.fire("change", { target: { value: "i1" } });
    els.opp.fire("change", { target: { value: "" } });
    els.motiv.fire("input", { target: { value: "Goal" } });
    els.adv.fire("change", { target: { checked: true } });
    rr.fire("change", { target: { value: "willpower" } });
    expect(d._data.claims.supportingIntimacyId).toBe("i1");
    expect(d._data.claims.opposingIntimacyId).toBeNull();
    expect(d._data.targetMotivation).toBe("Goal");
    expect(d._data.advancesMotivation).toBe(true);
    expect(d._data.rewardKind).toBe("willpower");
  });

  it("combo radio toggles the picker section and selectedComboId", () => {
    const radio = fakeEl();
    const { d, els } = renderSetup({ radios: [radio], checked: { value: "k1" } });
    d._onRender(CAPS0, {});
    radio.fire("change");
    expect(d._data.selectedComboId).toBe("k1");
    expect(els.picker.style.display).toBe("none");
  });

  it("combo radio cleared shows the picker again", () => {
    const radio = fakeEl();
    const { d, els } = renderSetup({ radios: [radio], checked: null });
    d._onRender(CAPS0, {});
    radio.fire("change");
    expect(d._data.selectedComboId).toBeNull();
    expect(els.picker.style.display).toBe("");
  });

  it("hides picker initially when a combo is preselected", () => {
    const { d, els } = renderSetup({ options: { selectedComboId: "k9" } });
    d._onRender(CAPS0, {});
    expect(els.picker.style.display).toBe("none");
  });

  it("stunt selector shows motivation row at 1+ and reward row at 2+", () => {
    const { d, els } = renderSetup();
    d._onRender(CAPS0, {});
    expect(els.motivRow.style.display).toBe("none");
    expect(els.rewardRow.style.display).toBe("none");
    els.stunt.value = "1"; els.stunt.fire("change");
    expect(els.motivRow.style.display).toBe("");
    expect(els.rewardRow.style.display).toBe("none");
    els.stunt.value = "3"; els.stunt.fire("change");
    expect(els.rewardRow.style.display).toBe("");
  });
});

// ── actions ──────────────────────────────────────────────────────────────────

function confirmSetup(data, options = {}) {
  const { d, resolve } = make({ target: defender(), attacker: attacker(), ...options });
  d.element = { querySelector: () => ({}) };
  restore = mockFormData(data);
  return { d, resolve };
}

describe("SocialAttackDialog confirm action", () => {
  it("warns and keeps the dialog open without a target", () => {
    const { d, resolve } = confirmSetup({}, { target: null });
    d._data.target = null;
    actions.confirmSocialAttack.call(d, {}, {});
    expect(ui.notifications.warn).toHaveBeenCalledWith("EX2E.NoTargetSelected");
    expect(resolve).not.toHaveBeenCalled();
  });

  it.each([
    [{ type: "npc" }, "x", "EX2E.MotivationBreakNpcDefenderUnsupported"],
    [{ id: "att" }, "x", "EX2E.MotivationBreakSelfAttack"],
    [{}, "  ", "EX2E.MotivationBreakBlankTarget"],
    [{}, "Old", "EX2E.MotivationBreakTargetEqualsCurrent"],
    [{ flags: { exalted2e: { motivationBreaks: { att: { status: "broken", targetMotivation: "Old" } } } } }, "New", "EX2E.MotivationBreakAlreadyBroken"],
  ])("rejects an invalid break-motivation start (%#)", (defOver, motivation, key) => {
    ui.notifications.warn.mockClear();
    const { d, resolve } = confirmSetup({ intent: "break-motivation", targetMotivation: motivation },
      { target: defender(defOver) });
    actions.confirmSocialAttack.call(d, {}, {});
    expect(ui.notifications.warn).toHaveBeenCalledWith(key);
    expect(resolve).not.toHaveBeenCalled();
  });

  it("falls back to the dialog intent and typed motivation for validation", () => {
    ui.notifications.warn.mockClear();
    const { d, resolve } = confirmSetup({}, { intent: "break-motivation" });
    actions.confirmSocialAttack.call(d, {}, {});
    expect(ui.notifications.warn).toHaveBeenCalledWith("EX2E.MotivationBreakBlankTarget");
    expect(resolve).not.toHaveBeenCalled();
  });

  it("resolves a full payload with coerced values", () => {
    const { d, resolve } = confirmSetup({
      attribute: "manipulation", ability: "performance", intent: "erode", subject: "Plea",
      supportingIntimacyId: "i1", supportingVirtue: true, immediateThreat: true,
      stuntDice: "2", stuntAdvancesMotivation: true, stuntRewardKind: "willpower",
      firstExcDice: "2", secondExcSucc: "1", moteType: "personal", targetMotivation: "Goal",
      "charm-a": true,
    }, { selectedComboId: "k" });
    d._pickerCharms = [{ id: "a" }, { id: "b" }];
    actions.confirmSocialAttack.call(d, {}, {});
    const payload = resolve.mock.calls[0][0];
    expect(payload).toMatchObject({
      attribute: "manipulation", ability: "performance", intent: "erode", subject: "Plea",
      stuntDice: 2, advancesMotivation: true, rewardKind: "willpower",
      charmIds: ["a"], firstExcDice: 2, secondExcSucc: 1, moteType: "personal",
      targetMotivation: "Goal", selectedComboId: "k",
    });
    expect(payload.claims).toMatchObject({ supportingIntimacyId: "i1", supportingVirtue: true,
      opposingIntimacyId: null, opposingVirtue: false, immediateThreat: true, unnaturalInfluence: false });
    expect(payload.defender).toBe(d._data.target);
    expect(d._resolved).toBe(true);
    expect(d.close).toHaveBeenCalled();
  });

  it("applies defaults for empty form data", () => {
    const { d, resolve } = confirmSetup({});
    actions.confirmSocialAttack.call(d, {}, {});
    expect(resolve.mock.calls[0][0]).toMatchObject({
      attribute: "charisma", ability: "presence", intent: "build", subject: "",
      stuntDice: 0, rewardKind: "motes", charmIds: [], firstExcDice: 0, secondExcSucc: 0,
      moteType: "peripheral", targetMotivation: "", selectedComboId: null,
    });
  });

  it("accepts a valid break-motivation start", () => {
    const { d, resolve } = confirmSetup({ intent: "break-motivation", targetMotivation: "New" });
    actions.confirmSocialAttack.call(d, {}, {});
    expect(resolve).toHaveBeenCalled();
  });
});

describe("SocialAttackDialog pickTarget / close / prompt", () => {
  it("pickTarget sets the target and re-renders when one is picked", async () => {
    vi.resetModules();
    const picked = defender({ id: "p" });
    vi.doMock("../../module/helpers/targeting.mjs", () => ({ pickTargetActor: vi.fn().mockResolvedValue(picked) }));
    const { SocialAttackDialog: Fresh } = await import("../../module/dialogs/social-attack-dialog.mjs");
    const d = new Fresh({}, vi.fn()); d.render = vi.fn();
    await Fresh.DEFAULT_OPTIONS.actions.pickTarget.call(d, {}, {});
    expect(d._data.target).toBe(picked);
    expect(d.render).toHaveBeenCalled();
    vi.doUnmock("../../module/helpers/targeting.mjs");
  }, 30000);

  it("pickTarget leaves the target alone when nothing is picked", async () => {
    vi.resetModules();
    vi.doMock("../../module/helpers/targeting.mjs", () => ({ pickTargetActor: vi.fn().mockResolvedValue(null) }));
    const { SocialAttackDialog: Fresh } = await import("../../module/dialogs/social-attack-dialog.mjs");
    const d = new Fresh({}, vi.fn()); d.render = vi.fn();
    await Fresh.DEFAULT_OPTIONS.actions.pickTarget.call(d, {}, {});
    expect(d._data.target).toBeNull();
    expect(d.render).not.toHaveBeenCalled();
    vi.doUnmock("../../module/helpers/targeting.mjs");
  }, 30000);

  it("_onClose resolves null only when unresolved", () => {
    const a = make(); a.d._onClose({});
    expect(a.resolve).toHaveBeenCalledWith(null);
    const b = make(); b.d._resolved = true; b.d._onClose({});
    expect(b.resolve).not.toHaveBeenCalled();
  });

  it("prompt returns a promise", () => {
    expect(SocialAttackDialog.prompt({})).toBeInstanceOf(Promise);
  });
});
