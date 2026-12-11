// tests/combat/social-steps.test.mjs
// The shared bodies of the social attack card buttons. Foundry-bound modules are injected through `deps`.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { resolveStep2 } from "../../module/rolls/social-attack-math.mjs";
import {
  performSocialStep2, performSocialResist, performSocialAccept, reverseSocialAttack,
  performMotivationRefuse, performMotivationBreak, performDisbelieveRoll,
} from "../../module/combat/social-steps.mjs";

const EX2E = { LIMIT_ACCRUAL_SPLATS: ["solar"] };
let settings;
let actors;

beforeEach(() => {
  settings = { useIntimacyIntensity: false };
  actors = new Map();
  globalThis.ui = { notifications: { info: vi.fn(), warn: vi.fn() } };
  globalThis.game = {
    settings: { get: (_s, k) => settings[k] },
    i18n: { localize: k => k, format: (k) => k },
    actors: { get: id => actors.get(id) },
    user: { isGM: true },
  };
});
afterEach(() => { delete globalThis.game; delete globalThis.ui; });

const makeItems = (list = []) => {
  const arr = [...list];
  arr.get = id => arr.find(i => i.id === id);
  return arr;
};
const makeIntimacy = (sys = {}, name = "Loyalty") => {
  const system = { strength: 2, ablationDamage: 0, intensity: "major", ...sys };
  const it = { id: "int1", name, system, update: vi.fn(async () => {}), delete: vi.fn(async () => {}), toObject: () => ({ name, system: { ...system } }) };
  return it;
};
const makeDefender = ({ items = [], system = {}, flags = {}, type = "character" } = {}) => {
  const d = {
    id: "def", name: "Def", type, flags,
    items: makeItems(items),
    system: { willpower: { value: 5, max: 8 }, limit: 0, exaltType: "solar", motes: {}, virtues: { conviction: { value: 3 } }, ...system },
    update: vi.fn(async () => {}),
    spendMotes: vi.fn(async () => ({ fromPrimary: 1, fromSecondary: 0, primaryPool: "personal", secondaryPool: "peripheral" })),
    createEmbeddedDocuments: vi.fn(async () => []),
  };
  actors.set("def", d);
  return d;
};
const baseRecord = (over = {}) => ({
  attackerId: "att", defenderId: "def", intent: "build", wpToResist: 2, unnaturalInfluence: false, ...over,
});

describe("performSocialResist", () => {
  it("spends the Willpower and returns the resisted resolution", async () => {
    const defender = makeDefender();
    const out = await performSocialResist({ record: baseRecord(), defender }, { EX2E });
    expect(defender.update).toHaveBeenCalledWith({ "system.willpower.value": 3 });
    expect(out.resolution).toEqual({
      outcome: "resisted", wpSpentByDefender: 2,
      erodedIntimacyId: null, erodedIntimacyStrengthBefore: null, erodedIntimacyStrengthAfter: null, erodedIntimacyName: null,
    });
  });

  it("fails and writes nothing when the defender cannot pay", async () => {
    const defender = makeDefender({ system: { willpower: { value: 1, max: 8 } } });
    const out = await performSocialResist({ record: baseRecord(), defender }, { EX2E });
    expect(out).toEqual({ failed: "insufficient-willpower" });
    expect(defender.update).not.toHaveBeenCalled();
  });

  it("adds 1 Limit once for unnatural influence on a Limit splat", async () => {
    const defender = makeDefender();
    const record = baseRecord({ unnaturalInfluence: true });
    await performSocialResist({ record, defender }, { EX2E });
    expect(defender.update).toHaveBeenCalledWith({
      "system.limit": 1, "flags.exalted2e.socialScene.att.unnaturalLimitGranted": true,
    });
    expect(ui.notifications.info).toHaveBeenCalledTimes(1);

    defender.update.mockClear();
    defender.flags = { exalted2e: { socialScene: { att: { unnaturalLimitGranted: true } } } };
    await performSocialResist({ record, defender }, { EX2E });
    expect(defender.update.mock.calls.some(c => "system.limit" in c[0])).toBe(false);
  });

  it("does not add Limit for a splat outside the accrual list", async () => {
    const defender = makeDefender({ system: { exaltType: "lunar" } });
    await performSocialResist({ record: baseRecord({ unnaturalInfluence: true }), defender }, { EX2E });
    expect(defender.update.mock.calls.some(c => "system.limit" in c[0])).toBe(false);
  });

  it("adds the Willpower to wpDrainedNatural for natural influence", async () => {
    const defender = makeDefender({ flags: { exalted2e: { socialScene: { att: { wpDrainedNatural: 1 } } } } });
    await performSocialResist({ record: baseRecord(), defender }, { EX2E });
    expect(defender.update).toHaveBeenCalledWith({ "flags.exalted2e.socialScene.att.wpDrainedNatural": 3 });
  });
});

describe("performSocialAccept", () => {
  const applySocialInfluenceEffects = vi.fn(async () => ["ae1"]);
  beforeEach(() => applySocialInfluenceEffects.mockClear());

  it("build intent gives accepted-narration and applies the influence effects", async () => {
    const defender = makeDefender();
    const out = await performSocialAccept({ record: baseRecord({ attackerCharmKeywords: ["Illusion"] }), defender }, { applySocialInfluenceEffects });
    expect(out.resolution.outcome).toBe("accepted-narration");
    expect(out.resolution.intimacySnapshot).toBeNull();
    expect(out.appliedInfluenceEffectIds).toEqual(["ae1"]);
    expect(applySocialInfluenceEffects).toHaveBeenCalledWith(defender, { attackerId: "att", sourceByKeyword: {}, keywords: ["Illusion"] });
  });

  it("erode with a missing intimacy gives accepted-narration", async () => {
    const defender = makeDefender();
    const out = await performSocialAccept({ record: baseRecord({ intent: "erode", targetedIntimacyId: "gone" }), defender }, { applySocialInfluenceEffects });
    expect(out.resolution.outcome).toBe("accepted-narration");
  });

  it("erode adds ablation below conviction", async () => {
    const intimacy = makeIntimacy();
    const defender = makeDefender({ items: [intimacy] });
    const out = await performSocialAccept({ record: baseRecord({ intent: "erode", targetedIntimacyId: "int1" }), defender }, { applySocialInfluenceEffects });
    expect(intimacy.update).toHaveBeenCalledWith({ "system.ablationDamage": 1 });
    expect(out.resolution).toMatchObject({ outcome: "accepted-ablation", ablationDamageBefore: 0, ablationDamageAfter: 1, intimacyDeletedOnErode: false });
  });

  it("ablation reaching conviction lowers strength 2 to 1 and resets ablation", async () => {
    const intimacy = makeIntimacy({ ablationDamage: 2 });
    const defender = makeDefender({ items: [intimacy] });
    const out = await performSocialAccept({ record: baseRecord({ intent: "erode", targetedIntimacyId: "int1" }), defender }, { applySocialInfluenceEffects });
    expect(intimacy.update).toHaveBeenCalledWith({ "system.strength": 1, "system.ablationDamage": 0 });
    expect(out.resolution).toMatchObject({ outcome: "accepted-eroded", erodedIntimacyStrengthBefore: 2, erodedIntimacyStrengthAfter: 1, ablationDamageAfter: 0 });
  });

  it("strength 1 deletes the intimacy and stores a snapshot", async () => {
    const intimacy = makeIntimacy({ strength: 1, ablationDamage: 2 });
    const defender = makeDefender({ items: [intimacy] });
    const out = await performSocialAccept({ record: baseRecord({ intent: "erode", targetedIntimacyId: "int1" }), defender }, { applySocialInfluenceEffects });
    expect(intimacy.delete).toHaveBeenCalled();
    expect(out.resolution).toMatchObject({ intimacyDeletedOnErode: true, erodedIntimacyStrengthAfter: null, ablationDamageAfter: null });
    expect(out.resolution.intimacySnapshot.name).toBe("Loyalty");
  });

  it("with intensity on it steps minor/major/defining down", async () => {
    settings.useIntimacyIntensity = true;
    const intimacy = makeIntimacy({ intensity: "defining", ablationDamage: 2 });
    const defender = makeDefender({ items: [intimacy] });
    const out = await performSocialAccept({ record: baseRecord({ intent: "erode", targetedIntimacyId: "int1" }), defender }, { applySocialInfluenceEffects });
    expect(intimacy.update).toHaveBeenCalledWith({ "system.intensity": "major", "system.ablationDamage": 0 });
    expect(out.resolution).toMatchObject({ erodedIntimacyStrengthBefore: "defining", erodedIntimacyStrengthAfter: "major" });

    const minor = makeIntimacy({ intensity: "minor", ablationDamage: 2 });
    const d2 = makeDefender({ items: [minor] });
    const out2 = await performSocialAccept({ record: baseRecord({ intent: "erode", targetedIntimacyId: "int1" }), defender: d2 }, { applySocialInfluenceEffects });
    expect(minor.delete).toHaveBeenCalled();
    expect(out2.resolution.intimacyDeletedOnErode).toBe(true);
  });
});

describe("reverseSocialAttack", () => {
  const clearSocialInfluenceEffects = vi.fn(async () => {});
  beforeEach(() => clearSocialInfluenceEffects.mockClear());
  const resolution = (over = {}) => ({ outcome: "accepted-narration", wpSpentByDefender: 0, erodedIntimacyId: null, ...over });

  it("refunds Willpower capped at max", async () => {
    const defender = makeDefender({ system: { willpower: { value: 7, max: 8 } } });
    actors.set("att", { id: "att", update: vi.fn(), system: { motes: {} } });
    await reverseSocialAttack(baseRecord({ resolution: resolution({ outcome: "resisted", wpSpentByDefender: 3 }) }), { clearSocialInfluenceEffects });
    expect(defender.update).toHaveBeenCalledWith({ "system.willpower.value": 8 });
  });

  it("restores a deleted intimacy from the snapshot", async () => {
    const defender = makeDefender();
    actors.set("att", { id: "att", update: vi.fn(), system: { motes: {} } });
    const snap = { name: "Loyalty" };
    await reverseSocialAttack(baseRecord({ resolution: resolution({ erodedIntimacyId: "int1", intimacyDeletedOnErode: true, intimacySnapshot: snap }) }), { clearSocialInfluenceEffects });
    expect(defender.createEmbeddedDocuments).toHaveBeenCalledWith("Item", [snap]);
  });

  it("restores ablation and strength", async () => {
    const intimacy = makeIntimacy({ strength: 1, ablationDamage: 0 });
    const defender = makeDefender({ items: [intimacy] });
    actors.set("att", { id: "att", update: vi.fn(), system: { motes: {} } });
    await reverseSocialAttack(baseRecord({ resolution: resolution({
      erodedIntimacyId: "int1", ablationDamageBefore: 2, erodedIntimacyStrengthBefore: 2, erodedIntimacyStrengthAfter: 1,
    }) }), { clearSocialInfluenceEffects });
    expect(intimacy.update).toHaveBeenCalledWith({ "system.ablationDamage": 2, "system.strength": 2 });
    expect(defender.update).not.toHaveBeenCalled();
  });

  it("only restores ablation when the strength did not change", async () => {
    const intimacy = makeIntimacy();
    makeDefender({ items: [intimacy] });
    actors.set("att", { id: "att", update: vi.fn(), system: { motes: {} } });
    await reverseSocialAttack(baseRecord({ resolution: resolution({
      erodedIntimacyId: "int1", ablationDamageBefore: 0, erodedIntimacyStrengthBefore: 2, erodedIntimacyStrengthAfter: 2,
    }) }), { clearSocialInfluenceEffects });
    expect(intimacy.update).toHaveBeenCalledWith({ "system.ablationDamage": 0 });
  });

  it("refunds defender motes and attacker Excellency motes, capped at max", async () => {
    const defender = makeDefender({ system: { motes: { personal: { value: 4, max: 5 }, peripheral: { value: 0, max: 10 } } } });
    const attacker = { id: "att", update: vi.fn(async () => {}), system: { motes: { peripheral: { value: 9, max: 10 } } } };
    actors.set("att", attacker);
    await reverseSocialAttack(baseRecord({
      resolution: resolution(),
      defenderMoteSpend: { fromPrimary: 3, fromSecondary: 2, primaryPool: "personal", secondaryPool: "peripheral" },
      attackerExcMoteCost: 4, attackerMoteType: "peripheral",
    }), { clearSocialInfluenceEffects });
    expect(defender.update).toHaveBeenCalledWith({ "system.motes.personal.value": 5, "system.motes.peripheral.value": 2 });
    expect(attacker.update).toHaveBeenCalledWith({ "system.motes.peripheral.value": 10 });
  });

  it("a miss has no resolution: it still refunds motes and does not throw", async () => {
    const defender = makeDefender({ system: { motes: { personal: { value: 1, max: 5 }, peripheral: { value: 0, max: 10 } } } });
    const attacker = { id: "att", update: vi.fn(async () => {}), system: { motes: { peripheral: { value: 5, max: 10 } } } };
    actors.set("att", attacker);
    await reverseSocialAttack(baseRecord({
      resolution: null,
      defenderMoteSpend: { fromPrimary: 2, fromSecondary: 0, primaryPool: "personal", secondaryPool: "peripheral" },
      attackerExcMoteCost: 3, attackerMoteType: "peripheral",
    }), { clearSocialInfluenceEffects });
    expect(defender.update).toHaveBeenCalledWith({ "system.motes.personal.value": 3, "system.motes.peripheral.value": 0 });
    expect(attacker.update).toHaveBeenCalledWith({ "system.motes.peripheral.value": 8 });
  });

  it("clears the influence effects through the injected helper", async () => {
    const defender = makeDefender();
    actors.set("att", { id: "att", update: vi.fn(), system: { motes: {} } });
    await reverseSocialAttack(baseRecord({ resolution: resolution(), appliedInfluenceEffectIds: ["ae1"] }), { clearSocialInfluenceEffects });
    expect(clearSocialInfluenceEffects).toHaveBeenCalledWith(defender, ["ae1"]);
  });

  it("still runs the permanent Willpower and broken motivation refunds", async () => {
    const defender = makeDefender({
      system: { willpower: { value: 4, max: 6 } },
      flags: { exalted2e: { motivationBreaks: { att: { successfulHits: 2, defenderPermWpSpent: 1, attemptCount: 1 } } } },
    });
    actors.set("att", { id: "att", update: vi.fn(), system: { motes: {} } });
    await reverseSocialAttack(baseRecord({
      resolution: resolution(),
      defenderPermWpDelta: { valueDelta: 0 },
      brokenInThisAttack: true, brokenFromMotivation: "Duty",
      isMotivationBreak: true,
    }), { clearSocialInfluenceEffects });
    const keys = defender.update.mock.calls.map(c => Object.keys(c[0]).join(","));
    expect(keys.some(k => k.includes("system.willpower.max"))).toBe(true);
    expect(defender.update).toHaveBeenCalledWith({ "system.motivation": "Duty" });
    expect(defender.update).toHaveBeenCalledWith({ "flags.exalted2e.motivationBreaks.-=att": null });
  });
});

describe("performSocialStep2", () => {
  const noPassives = {
    hasShapingImmunityFromCharms: () => false,
    hasLimitBreakInfluenceImmunityFromCharms: () => false,
    getIntimacyProtectionFromCharms: () => [],
  };
  const stepRecord = (over = {}) => baseRecord({
    rollSuccesses: 6, baseMDV: 3, stackingMod: 0, mdvShiftFromApp: 0, preStep2EffectiveMDV: 3, umiCostSum: 0, ...over,
  });
  const charm = (over = {}) => ({
    id: "c1", type: "charm", name: "Ward",
    system: { charmType: "reflexive", steps: [2], ability: "integrity", keywords: [], ...over },
    activateCharm: vi.fn(async () => {}),
  });

  it("returns null when the dialog is closed", async () => {
    const defender = makeDefender();
    const out = await performSocialStep2({ record: stepRecord(), defender }, { ...noPassives, dialog: async () => null });
    expect(out).toBeNull();
  });

  it("returns the resolved outcome with no charms and no Excellency", async () => {
    const defender = makeDefender();
    const dialogResult = { charmIds: [], firstExcDice: 0, secondExcSucc: 0, moteType: "personal" };
    const record = stepRecord();
    const out = await performSocialStep2({ record, defender }, { ...noPassives, dialog: async () => dialogResult });
    const expected = resolveStep2({
      rollSuccesses: 6, baseMDV: 3, stackingMod: 0, mdvShiftFromApp: 0, halveMDV: false,
      isUnnatural: false, autoFailedByNaturalCap: undefined, firstExcDice: 0, secondExcSucc: 0,
      activatedKeywords: new Set(), umiCostSum: 0,
    });
    expect(out).toEqual({ dialogResult, resolved: expected, activatedCharmIds: [], defenderMoteSpend: null, resolution: null });
    expect(defender.spendMotes).not.toHaveBeenCalled();
  });

  it("returns null when the defender cannot pay the Excellency motes", async () => {
    const defender = makeDefender();
    defender.spendMotes = vi.fn(async () => null);
    const out = await performSocialStep2({ record: stepRecord(), defender },
      { ...noPassives, dialog: async () => ({ charmIds: [], firstExcDice: 2, secondExcSucc: 0, moteType: "personal" }) });
    expect(out).toBeNull();
    expect(defender.spendMotes).toHaveBeenCalledWith(2, "personal");
  });

  it("a Perfect Mental Defense charm keyword gives perfectDefense and the perfect-defended resolution", async () => {
    const c = charm({ keywords: ["Perfect Mental Defense"] });
    const defender = makeDefender({ items: [c] });
    const out = await performSocialStep2({ record: stepRecord(), defender },
      { ...noPassives, dialog: async () => ({ charmIds: ["c1"], firstExcDice: 0, secondExcSucc: 0 }) });
    expect(c.activateCharm).toHaveBeenCalledWith({ skipXpConfirm: true, via: "step2-social" });
    expect(out.activatedCharmIds).toEqual(["c1"]);
    expect(out.resolved.perfectDefense).toBe(true);
    expect(out.resolution.outcome).toBe("perfect-defended");
  });

  it("Limit Break immunity and a protected intimacy add the keyword", async () => {
    const defender = makeDefender({ system: { limit: { value: 10 } } });
    const dialog = async () => ({ charmIds: [], firstExcDice: 0, secondExcSucc: 0 });
    const lb = await performSocialStep2({ record: stepRecord(), defender },
      { ...noPassives, hasLimitBreakInfluenceImmunityFromCharms: () => true, dialog });
    expect(lb.resolved.perfectDefense).toBe(true);

    const intimacy = makeIntimacy({ type: "tie" }, "Mother");
    const d2 = makeDefender({ items: [intimacy] });
    const prot = await performSocialStep2({ record: stepRecord({ targetedIntimacyId: "int1" }), defender: d2 },
      { ...noPassives, getIntimacyProtectionFromCharms: () => [{ description: "mother", type: "tie" }], dialog });
    expect(prot.resolved.perfectDefense).toBe(true);
  });

  it("Shaping immunity applies only to shaping attacks", async () => {
    const defender = makeDefender();
    const dialog = async () => ({ charmIds: [], firstExcDice: 0, secondExcSucc: 0 });
    const deps = { ...noPassives, hasShapingImmunityFromCharms: () => true, dialog };
    expect((await performSocialStep2({ record: stepRecord(), defender }, deps)).resolved.perfectDefense).toBe(false);
    expect((await performSocialStep2({ record: stepRecord({ isShaping: true }), defender }, deps)).resolved.perfectDefense).toBe(true);
  });
});

describe("performMotivationRefuse", () => {
  const camp = { successfulHits: 1, defenderPermWpSpent: 0, status: "active" };
  it("spends one permanent Willpower and bumps the campaign", async () => {
    const defender = makeDefender({ system: { willpower: { value: 5, max: 8 } }, flags: { exalted2e: { motivationBreaks: { att: camp } } } });
    const out = await performMotivationRefuse({ record: baseRecord({ isMotivationBreak: true }), defender });
    expect(defender.update).toHaveBeenNthCalledWith(1, { "system.willpower.max": 7, "system.willpower.value": 5 }, { bypassPurchaseLock: true });
    expect(defender.update).toHaveBeenNthCalledWith(2, {
      "flags.exalted2e.motivationBreaks.att.successfulHits": 2,
      "flags.exalted2e.motivationBreaks.att.defenderPermWpSpent": 1
    });
    expect(out.defenderPermWpDelta).toEqual({ maxDelta: -1, valueDelta: 0 });
    expect(out.resolution.outcome).toBe("break-refused");
    expect(out.resolution.wpSpentByDefender).toBe(0);
  });
  it("clamps value to the new max", async () => {
    const defender = makeDefender({ system: { willpower: { value: 8, max: 8 } } });
    const out = await performMotivationRefuse({ record: baseRecord(), defender });
    expect(out.defenderPermWpDelta).toEqual({ maxDelta: -1, valueDelta: -1 });
    expect(defender.update).toHaveBeenCalledTimes(1);
  });
  it("returns null when there is no permanent Willpower", async () => {
    const defender = makeDefender({ system: { willpower: { value: 0, max: 0 } } });
    expect(await performMotivationRefuse({ record: baseRecord(), defender })).toBeNull();
    expect(defender.update).not.toHaveBeenCalled();
  });
});

describe("performMotivationBreak", () => {
  it("flips the motivation and marks the campaign broken", async () => {
    const defender = makeDefender({ system: { motivation: "Old" }, flags: { exalted2e: { motivationBreaks: { att: { successfulHits: 2 } } } } });
    const out = await performMotivationBreak({ record: baseRecord({ targetMotivation: "New" }), defender });
    expect(defender.update).toHaveBeenNthCalledWith(1, { "system.motivation": "New" });
    expect(defender.update).toHaveBeenNthCalledWith(2, {
      "flags.exalted2e.motivationBreaks.att.status": "broken",
      "flags.exalted2e.motivationBreaks.att.successfulHits": 3
    });
    expect(out.brokenInThisAttack).toBe(true);
    expect(out.brokenFromMotivation).toBe("Old");
    expect(out.resolution.outcome).toBe("broken");
  });
  it("handles a missing campaign and blank motivation", async () => {
    const defender = makeDefender();
    const out = await performMotivationBreak({ record: baseRecord(), defender });
    expect(defender.update).toHaveBeenCalledTimes(1);
    expect(out.brokenFromMotivation).toBe("");
  });
});

describe("performDisbelieveRoll", () => {
  const ae = (id, keyword) => ({ id, name: "Mask " + id, flags: { exalted2e: { socialInfluence: true, keyword } }, delete: vi.fn(async () => {}) });
  const mk = (effects, attrs = {}) => ({ id: "def", name: "Def", effects, system: { attributes: { perception: { value: 3 } }, abilities: { investigation: { value: 2 } }, ...attrs } });
  const attacker = { system: { essence: { value: 2 } } };
  it("reports not found without rolling", async () => {
    const roll = vi.fn(); const postNotice = vi.fn();
    const out = await performDisbelieveRoll({ defender: mk([ae("a", "Compulsion")]), attacker }, { roll, postNotice });
    expect(out).toEqual({ found: false, successes: 0, disbelieved: false });
    expect(roll).not.toHaveBeenCalled();
  });
  it("deletes the newest Illusion effect on success", async () => {
    const a = ae("a", "Illusion"), b = ae("b", "Illusion");
    const roll = vi.fn(async () => 2); const postNotice = vi.fn(async () => {});
    const defender = mk([a, b]);
    const out = await performDisbelieveRoll({ defender, attacker }, { roll, postNotice });
    expect(roll).toHaveBeenCalledWith({ defender, pool: 5, diff: 2 });
    expect(b.delete).toHaveBeenCalled(); expect(a.delete).not.toHaveBeenCalled();
    expect(postNotice).toHaveBeenCalledWith("illusionDisbelieved", { charm: "Mask b" }, { actor: defender });
    expect(out).toEqual({ found: true, successes: 2, disbelieved: true });
  });
  it("keeps the effect on failure and uses at least 1 die", async () => {
    const a = ae("a", "Illusion");
    const roll = vi.fn(async () => 1); const postNotice = vi.fn(async () => {});
    const defender = mk([a], { attributes: {}, abilities: {} });
    const out = await performDisbelieveRoll({ defender, attacker }, { roll, postNotice });
    expect(roll).toHaveBeenCalledWith({ defender, pool: 1, diff: 2 });
    expect(a.delete).not.toHaveBeenCalled();
    expect(postNotice).toHaveBeenCalledWith("illusionHolds", {}, { actor: defender });
    expect(out.disbelieved).toBe(false);
  });
});

describe("reverseSocialAttack with motivation break fields", () => {
  it("refunds the permanent Willpower of a refusal", async () => {
    const defender = makeDefender({ system: { willpower: { value: 5, max: 7 } } });
    await reverseSocialAttack(baseRecord({ isMotivationBreak: true, defenderPermWpDelta: { maxDelta: -1, valueDelta: -1 } }), {});
    expect(defender.update).toHaveBeenCalledWith({ "system.willpower.max": 8, "system.willpower.value": 6 }, { bypassPurchaseLock: true });
  });
  it("restores a broken motivation", async () => {
    const defender = makeDefender({ system: { motivation: "New" } });
    await reverseSocialAttack(baseRecord({ isMotivationBreak: true, brokenInThisAttack: true, brokenFromMotivation: "Old" }), {});
    expect(defender.update).toHaveBeenCalledWith({ "system.motivation": "Old" });
  });
});
