// tests/combat/resist-steps.test.mjs
// The shared bodies of the status resist and hazard resistance buttons. Foundry-only modules are mocked.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const postNotice = vi.fn(async () => null);
const applyStatus = vi.fn(async () => {});
const rollAttributeAbility = vi.fn();
const rollCtor = vi.fn();
let nextRoll = { successes: 0 };
const evaluateCharmFormula = vi.fn((formula) => (Number.isFinite(Number(formula)) ? Number(formula) : 4));

vi.mock("../../module/helpers/notice-cards.mjs", () => ({ postNotice: (...a) => postNotice(...a) }));
vi.mock("../../module/documents/item.mjs", () => ({ evaluateCharmFormula: (...a) => evaluateCharmFormula(...a) }));
vi.mock("../../module/hooks/actor-lifecycle.mjs", () => ({ _applyStatusEffect: (...a) => applyStatus(...a) }));
vi.mock("../../module/rolls/exalted-roll.mjs", () => ({
  ExaltedRoll: class {
    constructor(o) { rollCtor(o); this.o = o; }
    async evaluate() { const r = nextRoll; return { ...r, present: r.present ?? (async () => {}) }; }
    static rollAttributeAbility(...a) { return rollAttributeAbility(...a); }
  },
}));

const { performStatusResist, performHazardResist } = await import("../../module/combat/resist-steps.mjs");

const makeTarget = ({ charms = [] } = {}) => ({
  name: "Bob",
  items: charms,
  getRollData: () => ({}),
  applyDamage: vi.fn(async () => {}),
});

beforeEach(() => {
  postNotice.mockClear(); applyStatus.mockClear(); rollAttributeAbility.mockReset(); rollCtor.mockClear(); evaluateCharmFormula.mockClear();
  globalThis.ChatMessage = { getSpeaker: ({ actor }) => ({ alias: actor.name }) };
  globalThis.game = { i18n: { localize: k => k } };
  nextRoll = { successes: 0 };
});
afterEach(() => { delete globalThis.ChatMessage; delete globalThis.game; });

describe("performStatusResist", () => {
  it("uses the stored dice, presents the roll as the target and applies the status on a failure", async () => {
    const target = makeTarget();
    const present = vi.fn(async () => {});
    nextRoll = { successes: 0, present };
    const out = await performStatusResist({ target, status: "Poison", onFail: "applyCrippling", resistPool: "@sta", storedDice: 3 });
    expect(rollCtor).toHaveBeenCalledWith(expect.objectContaining({ pool: 3 }));
    expect(present).toHaveBeenCalledWith({ actor: target, speaker: { alias: "Bob" } });
    expect(applyStatus).toHaveBeenCalledWith(target, "applyCrippling", "Poison");
    expect(evaluateCharmFormula).not.toHaveBeenCalled();
    expect(out).toEqual({ pool: 3, successes: 0, autoFail: false, resisted: false, applyStatus: true });
  });

  it("one success resists: no status is applied", async () => {
    nextRoll = { successes: 1 };
    const out = await performStatusResist({ target: makeTarget(), status: "Poison", onFail: "x", resistPool: "@sta", storedDice: 2 });
    expect(applyStatus).not.toHaveBeenCalled();
    expect(out).toMatchObject({ resisted: true, applyStatus: false, successes: 1 });
  });

  it("evaluates the formula for an old card without stored dice", async () => {
    await performStatusResist({ target: makeTarget(), status: "Poison", onFail: "x", resistPool: "@sta", storedDice: undefined });
    expect(evaluateCharmFormula).toHaveBeenCalledWith("@sta", {}, 0);
    expect(rollCtor).toHaveBeenCalledWith(expect.objectContaining({ pool: 4 }));
  });

  it("a pool of 0 posts the auto-fail notice, rolls nothing and applies the status", async () => {
    const target = makeTarget();
    const out = await performStatusResist({ target, status: "Poison", onFail: "x", resistPool: "0", storedDice: 0 });
    expect(rollCtor).not.toHaveBeenCalled();
    expect(postNotice).toHaveBeenCalledWith("statusResistAutoFail", { name: "Bob", status: "Poison" }, { actor: target });
    expect(applyStatus).toHaveBeenCalledOnce();
    expect(out).toMatchObject({ pool: 0, autoFail: true, resisted: false });
  });

  it("an active charm that negates Crippling stops an applyCrippling status, but the roll still fails", async () => {
    const charm = { type: "charm", system: { active: true, negatesCripplingEffect: true } };
    const out = await performStatusResist({ target: makeTarget({ charms: [charm] }), status: "Poison", onFail: "applyCrippling", resistPool: "@sta", storedDice: 2 });
    expect(applyStatus).not.toHaveBeenCalled();
    expect(out).toMatchObject({ resisted: false, applyStatus: false });
    // other onFail values are not negated
    await performStatusResist({ target: makeTarget({ charms: [charm] }), status: "Poison", onFail: "other", resistPool: "@sta", storedDice: 2 });
    expect(applyStatus).toHaveBeenCalledOnce();
  });
});

describe("performHazardResist", () => {
  const base = { traumaType: "lethal", difficulty: 3, hazardName: "Lava", damagePool: "5" };

  it("returns null and does nothing else when the roll was not made", async () => {
    rollAttributeAbility.mockResolvedValue(null);
    const actor = makeTarget();
    expect(await performHazardResist({ actor, ...base })).toBeNull();
    expect(postNotice).not.toHaveBeenCalled();
    expect(actor.applyDamage).not.toHaveBeenCalled();
  });

  it("rolls Stamina + Resistance and posts the resisted notice at the difficulty", async () => {
    const actor = makeTarget();
    rollAttributeAbility.mockResolvedValue({ successes: 3 });
    const out = await performHazardResist({ actor, ...base });
    expect(rollAttributeAbility).toHaveBeenCalledWith(actor, "stamina", "resistance");
    expect(postNotice).toHaveBeenCalledWith("hazardResisted", { actor: "Bob", hazard: "Lava" }, { actor });
    expect(actor.applyDamage).not.toHaveBeenCalled();
    expect(out).toEqual({ resisted: true, successes: 3, hits: 0 });
  });

  it("below the difficulty rolls damage, applies the hits and posts the damage notice", async () => {
    const actor = makeTarget();
    rollAttributeAbility.mockResolvedValue({ successes: 1 });
    const present = vi.fn(async () => {});
    nextRoll = { successes: 4, present };
    const out = await performHazardResist({ actor, ...base });
    expect(rollCtor).toHaveBeenCalledWith(expect.objectContaining({ pool: 5, flavor: "Lava", actorName: "Bob", cardFamily: "combat" }));
    expect(present).toHaveBeenCalledWith({ actor, speaker: { alias: "Bob" } });
    expect(actor.applyDamage).toHaveBeenCalledWith(4, "lethal");
    expect(postNotice).toHaveBeenCalledWith("hazardDamage", { actor: "Bob", hits: 4, traumaType: "lethal", hazard: "Lava" }, { actor });
    expect(out).toEqual({ resisted: false, successes: 1, hits: 4 });
  });

  it("applies no damage for 0 hits but still posts the damage notice, and floors the pool at 1", async () => {
    const actor = makeTarget();
    rollAttributeAbility.mockResolvedValue({ successes: 0 });
    evaluateCharmFormula.mockReturnValueOnce(0);
    nextRoll = { successes: 0 };
    const out = await performHazardResist({ actor, ...base, damagePool: "0" });
    expect(rollCtor).toHaveBeenCalledWith(expect.objectContaining({ pool: 1 }));
    expect(actor.applyDamage).not.toHaveBeenCalled();
    expect(postNotice).toHaveBeenCalledWith("hazardDamage", expect.objectContaining({ hits: 0 }), { actor });
    expect(out.hits).toBe(0);
  });

  it("falls back to Hazard when the name is empty", async () => {
    const actor = makeTarget();
    rollAttributeAbility.mockResolvedValue({ successes: 9 });
    await performHazardResist({ actor, ...base, hazardName: "" });
    expect(postNotice).toHaveBeenCalledWith("hazardResisted", { actor: "Bob", hazard: "Hazard" }, { actor });
  });
});
