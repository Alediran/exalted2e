import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../../module/documents/item.mjs", () => ({
  evaluateCharmFormula: (formula, rollData, fallback = 0) => {
    if (formula === "@pl") return rollData.purchaseLevel;
    if (formula === "null") return null;
    if (formula === "" || formula == null) return fallback;
    const n = Number(formula);
    return Number.isNaN(n) ? fallback : n;
  },
}));

const initialRemainingActions = vi.fn(() => null);
vi.mock("../../module/helpers/charm-deactivation.mjs", () => ({
  initialRemainingActions: (...a) => initialRemainingActions(...a),
}));

const { buildCharmSynthAEs, applyCharmAEs, deactivateForm, clearActorForms } =
  await import("../../module/combat/form-charms.mjs");

const charm = (system = {}, extra = {}) => ({ id: "c1", name: "Form Charm", img: "x.png", effects: [], system: { duration: "scene", keywords: [], ...system }, ...extra });
const changes = (sys, rollData) => buildCharmSynthAEs(charm(sys), rollData)[0]?.changes ?? [];
const asMap = list => Object.fromEntries(list.map(c => [c.key, c.value]));

beforeEach(() => initialRemainingActions.mockReset().mockReturnValue(null));

describe("buildCharmSynthAEs - soak bonus", () => {
  it("emits soak and hardness changes, skipping zeros", () => {
    const m = asMap(changes({ soakBonus: { enabled: true, bashing: 2, lethal: 0, aggravated: 1, hardnessAdd: 3 } }));
    expect(m).toEqual({
      "system.bonuses.soakBashing": "2", "system.bonuses.soakAggravated": "1", "system.bonuses.hardnessAdd": "3",
    });
  });
  it("formulas override flat values, falling back when the formula yields null", () => {
    const m = asMap(changes({ soakBonus: { enabled: true, bashing: 1, bashingFormula: "4", lethal: 2, lethalFormula: "null", aggravatedFormula: "5" } }));
    expect(m["system.bonuses.soakBashing"]).toBe("4");
    expect(m["system.bonuses.soakLethal"]).toBe("2");
    expect(m["system.bonuses.soakAggravated"]).toBe("5");
  });
  it("uses the selected option, clamped to the list", () => {
    const sb = { enabled: true, bashing: 9, options: [{ bashing: 1 }, { lethal: 2, hardnessAdd: 1 }] };
    expect(asMap(changes({ soakBonus: { ...sb, selectedOption: 1 } }))).toEqual({
      "system.bonuses.soakLethal": "2", "system.bonuses.hardnessAdd": "1" });
    expect(asMap(changes({ soakBonus: { ...sb, selectedOption: 99 } }))["system.bonuses.soakLethal"]).toBe("2");
    expect(asMap(changes({ soakBonus: { ...sb, selectedOption: -3 } }))["system.bonuses.soakBashing"]).toBe("1");
    expect(asMap(changes({ soakBonus: { ...sb } }))["system.bonuses.soakBashing"]).toBe("1");
  });
});

describe("buildCharmSynthAEs - health", () => {
  it("healthGrant picks the first option for a single choice", () => {
    const m = asMap(changes({ healthGrant: { enabled: true, selectedOption: 5, options: [{ zero: 1, one: 2, two: 3 }] } }));
    expect(m).toEqual({ "system.bonuses.healthGrantZero": "1", "system.bonuses.healthGrantOne": "2", "system.bonuses.healthGrantTwo": "3" });
  });
  it("healthGrant honours selectedOption among several, clamped", () => {
    const hg = { enabled: true, options: [{ zero: 1 }, { one: 4 }] };
    expect(asMap(changes({ healthGrant: { ...hg, selectedOption: 1 } }))).toEqual({ "system.bonuses.healthGrantOne": "4" });
    expect(asMap(changes({ healthGrant: { ...hg, selectedOption: 7 } }))).toEqual({ "system.bonuses.healthGrantOne": "4" });
    expect(asMap(changes({ healthGrant: { ...hg } }))).toEqual({ "system.bonuses.healthGrantZero": "1" });
  });
  it("healthGrant with no options yields nothing", () => {
    expect(buildCharmSynthAEs(charm({ healthGrant: { enabled: true } }))).toEqual([]);
  });
  it("temporary health levels use the formula, default 1, and the level key", () => {
    expect(asMap(changes({ temporaryHealthLevels: { enabled: true, formula: "3.7", level: "two" } })))
      .toEqual({ "system.bonuses.healthGrantTwo": "3" });
    expect(asMap(changes({ temporaryHealthLevels: { enabled: true, level: "one" } })))
      .toEqual({ "system.bonuses.healthGrantOne": "1" });
    expect(asMap(changes({ temporaryHealthLevels: { enabled: true } })))
      .toEqual({ "system.bonuses.healthGrantZero": "1" });
    expect(buildCharmSynthAEs(charm({ temporaryHealthLevels: { enabled: true, formula: "0" } }))).toEqual([]);
  });
  it("wound reduction: blank negates everything (4), otherwise the absolute formula", () => {
    expect(asMap(changes({ woundReduction: { enabled: true, formula: "" } }))["system.bonuses.woundPenaltyReduction"]).toBe("4");
    expect(asMap(changes({ woundReduction: { enabled: true } }))["system.bonuses.woundPenaltyReduction"]).toBe("4");
    expect(asMap(changes({ woundReduction: { enabled: true, formula: "-2" } }))["system.bonuses.woundPenaltyReduction"]).toBe("2");
    expect(buildCharmSynthAEs(charm({ woundReduction: { enabled: true, formula: "abc" } }))).toEqual([]);
  });
});

describe("buildCharmSynthAEs - stat, DV, rate, motes", () => {
  it("stat boosts need a path and a non-zero numeric value", () => {
    const m = changes({ statBoost: { enabled: true, changes: [
      { path: "system.attributes.strength.value", value: "2" }, { path: "", value: "3" },
      { path: "system.x", value: "0" }, { path: "system.y", value: "abc" } ] } });
    expect(m).toEqual([{ key: "system.attributes.strength.value", type: "add", value: "2" }]);
  });
  it("DV bonus scales flat values by purchase level and honours formulas", () => {
    const flat = asMap(changes({ purchaseLevel: 2, dvBonus: { enabled: true, dodgeBonus: 1, parryBonus: 2 } }));
    expect(flat).toEqual({ "system.bonuses.dodgeBonus": "2", "system.bonuses.parryBonus": "4" });
    const formula = asMap(changes({ purchaseLevel: 3, dvBonus: { enabled: true, dodgeBonusFormula: "@pl", parryBonusFormula: "null", parryBonus: 1 } }));
    expect(formula).toEqual({ "system.bonuses.dodgeBonus": "3", "system.bonuses.parryBonus": "3" });
    expect(asMap(changes({ dvBonus: { enabled: true, dodgeBonus: 2 } }))["system.bonuses.dodgeBonus"]).toBe("2");
  });
  it("DV bonus penalty-ignore data goes to flags", () => {
    const [ae] = buildCharmSynthAEs(charm({ dvBonus: { enabled: true, ignoreAllPenalties: true } }));
    expect(ae.changes).toEqual([]);
    expect(ae.flags.exalted2e.dvBonusIgnore).toEqual({ all: true, types: [] });
    const [ae2] = buildCharmSynthAEs(charm({ dvBonus: { enabled: true, ignorePenaltyTypes: ["wound"] } }));
    expect(ae2.flags.exalted2e.dvBonusIgnore).toEqual({ all: false, types: ["wound"] });
  });
  it("rate bonus floors its formula", () => {
    expect(asMap(changes({ rateBonus: { enabled: true, formula: "2.9" } }))["system.bonuses.rateBonus"]).toBe("2");
    expect(buildCharmSynthAEs(charm({ rateBonus: { enabled: true } }))).toEqual([]);
  });
  it("mote pool bonus targets the chosen pool", () => {
    expect(asMap(changes({ motePoolBonus: { enabled: true, amount: 5, pool: "personal" } }))).toEqual({ "system.bonuses.motePersonal": "5" });
    expect(asMap(changes({ motePoolBonus: { enabled: true, amount: 3 } }))).toEqual({ "system.bonuses.motePeripheral": "3" });
    expect(buildCharmSynthAEs(charm({ motePoolBonus: { enabled: true, amount: 0 } }))).toEqual([]);
  });
});

describe("buildCharmSynthAEs - flags-only mechanics", () => {
  const flags = sys => buildCharmSynthAEs(charm(sys))[0]?.flags.exalted2e;

  it("extra actions keep the floored max formula", () => {
    expect(flags({ extraActions: { enabled: true, maxFormula: "2.6" } }).extraActionsMax).toBe(2);
    expect(flags({ extraActions: { enabled: true } })).toBeUndefined();
    expect(flags({ extraActions: { enabled: true, maxFormula: "0" } })).toBeUndefined();
  });
  it("speed modifier uses the delta formula or flat delta and a default minimum of 3", () => {
    expect(flags({ speedModifier: { enabled: true, deltaFormula: "-2", minimum: 1 } }).speedModifier).toEqual({ delta: -2, minimum: 1 });
    expect(flags({ speedModifier: { enabled: true, delta: 1 } }).speedModifier).toEqual({ delta: 1, minimum: 3 });
    expect(flags({ speedModifier: { enabled: true } }).speedModifier).toEqual({ delta: 0, minimum: 3 });
  });
  it("hazard immunity defaults to natural", () => {
    expect(flags({ hazardImmunity: { enabled: true } }).hazardImmunity).toBe("natural");
    expect(flags({ hazardImmunity: { enabled: true, scope: "all" } }).hazardImmunity).toBe("all");
  });
  it("attack bonus is cloned from the data model when possible", () => {
    const viaModel = flags({ attackBonus: { enabled: true, x: 1 }, toObject: () => ({ attackBonus: { enabled: true, x: 2 } }) });
    expect(viaModel.tierAttackBonus).toEqual({ enabled: true, x: 2 });
    const clone = flags({ attackBonus: { enabled: true, x: 1 } });
    expect(clone.tierAttackBonus).toEqual({ enabled: true, x: 1 });
  });
  it("records the enhanced charm uid", () => {
    expect(flags({ enhancesCharmUid: "uid-1" }).enhancesCharmUid).toBe("uid-1");
  });
});

describe("buildCharmSynthAEs - envelope", () => {
  it("returns nothing when no mechanic is enabled", () => {
    expect(buildCharmSynthAEs(charm())).toEqual([]);
  });
  it("tags the AE with charm source, duration and stackable keyword", () => {
    const [ae] = buildCharmSynthAEs(charm({ keywords: ["Stackable"], rateBonus: { enabled: true, formula: "1" } }));
    expect(ae).toMatchObject({ name: "Form Charm", img: "x.png", disabled: false, transfer: false });
    expect(ae.flags.exalted2e).toMatchObject({ synthAE: true, charmSource: "c1", charmDuration: "scene", charmStackable: true });
    expect(ae.flags.exalted2e).not.toHaveProperty("remainingActions");
  });
  it("falls back to the default icon, and adds remainingActions when the duration tracks actions", () => {
    initialRemainingActions.mockReturnValue(3);
    const c = charm({ rateBonus: { enabled: true, formula: "1" } }, { img: undefined });
    const [ae] = buildCharmSynthAEs(c);
    expect(ae.img).toBe("icons/magic/fire/flame-burning-orange.webp");
    expect(ae.flags.exalted2e.remainingActions).toBe(3);
  });
  it("tolerates a charm without keywords", () => {
    const c = charm({ rateBonus: { enabled: true, formula: "1" } });
    delete c.system.keywords;
    expect(buildCharmSynthAEs(c)[0].flags.exalted2e.charmStackable).toBe(false);
  });
});

describe("applyCharmAEs", () => {
  const effect = (data) => ({ toObject: () => ({ name: "Embedded", ...data }) });

  it("returns [] without an actor or charm", async () => {
    expect(await applyCharmAEs(null, charm())).toEqual([]);
    expect(await applyCharmAEs({}, null)).toEqual([]);
  });
  it("returns [] when there is nothing to create", async () => {
    const actor = { createEmbeddedDocuments: vi.fn() };
    expect(await applyCharmAEs(actor, charm())).toEqual([]);
    expect(actor.createEmbeddedDocuments).not.toHaveBeenCalled();
  });
  it("tags embedded effects and appends synthesized ones", async () => {
    initialRemainingActions.mockReturnValue(2);
    const created = [{ id: "ae" }];
    const actor = { createEmbeddedDocuments: vi.fn().mockResolvedValue(created) };
    const c = charm({ keywords: ["Stackable"], rateBonus: { enabled: true, formula: "1" } },
      { effects: [effect({ flags: { other: 1 } }), effect({})] });
    expect(await applyCharmAEs(actor, c)).toBe(created);
    const [type, data] = actor.createEmbeddedDocuments.mock.calls[0];
    expect(type).toBe("ActiveEffect");
    expect(data).toHaveLength(3);
    expect(data[0].flags.other).toBe(1);
    expect(data[0].flags.exalted2e).toEqual({ charmSource: "c1", charmDuration: "scene", charmStackable: true, remainingActions: 2 });
    expect(data[1].flags.exalted2e.charmSource).toBe("c1");
    expect(data[2].flags.exalted2e.synthAE).toBe(true);
  });
  it("omits remainingActions for untracked durations and tolerates missing keywords", async () => {
    const actor = { createEmbeddedDocuments: vi.fn().mockResolvedValue([]) };
    const c = charm({}, { effects: [effect({})] });
    delete c.system.keywords;
    await applyCharmAEs(actor, c);
    const flags = actor.createEmbeddedDocuments.mock.calls[0][1][0].flags.exalted2e;
    expect(flags).not.toHaveProperty("remainingActions");
    expect(flags.charmStackable).toBe(false);
  });
});

describe("deactivateForm / clearActorForms", () => {
  const form = (active = true, keywords = ["Form-type"], type = "charm") => ({
    type, system: { keywords, active }, actor: {},
    _removeCharmWeaponArtifacts: vi.fn().mockResolvedValue(), update: vi.fn().mockResolvedValue(),
  });

  it("deactivateForm tears down artifacts then clears the active flag", async () => {
    const f = form();
    await deactivateForm(f);
    expect(f._removeCharmWeaponArtifacts).toHaveBeenCalled();
    expect(f.update).toHaveBeenCalledWith({ "system.active": false });
  });
  it("deactivateForm ignores charms without an actor", async () => {
    const f = form();
    f.actor = null;
    await deactivateForm(f);
    await deactivateForm(null);
    expect(f.update).not.toHaveBeenCalled();
  });
  it("clearActorForms deactivates only active Form-type charms", async () => {
    const on = form(), off = form(false), other = form(true, ["Combo-OK"]), notCharm = form(true, ["Form-type"], "weapon");
    const noKw = form(); noKw.system.keywords = undefined;
    await clearActorForms({ items: [on, off, other, notCharm, noKw] });
    expect(on.update).toHaveBeenCalled();
    for (const f of [off, other, notCharm, noKw]) expect(f.update).not.toHaveBeenCalled();
    await clearActorForms(null);
  });
});
