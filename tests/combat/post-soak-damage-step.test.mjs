// rollDamageStep and the post-soak mote spend: the card path asks in a dialog as before; the ephemeral
// flow passes the amount in (already spent) and the dialog is skipped.
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

vi.mock("../../module/documents/item.mjs", () => ({ evaluateCharmFormula: vi.fn() }));
vi.mock("../../module/combat/foreign-writes-game.mjs", () => ({ relayActorOp: vi.fn() }));
vi.mock("../../module/hooks/_chat-card-helpers.mjs", () => ({
  isActorSentient: vi.fn(), computeMoteRecoveryAmount: vi.fn(), scaleTargetEffectByDamage: vi.fn(),
}));

const { rollDamageStep, postSoakOfferFor } = await import("../../module/combat/attack-steps.mjs");

const charm = { type: "charm", system: { active: true, postSoakDamageReductionPerMote: 1 } };
const makeTarget = (over = {}) => ({
  name: "Bob", type: "character", items: [charm], effects: [], system: { motes: { peripheral: { value: 2 }, personal: { value: 3 } } },
  testUserPermission: () => true, spendMotes: vi.fn().mockResolvedValue(), ...over,
});
const inputs = { damagePool: 4, damageType: "lethal", overwhelming: 1, postSoakDice: 0, minimumDamage: 0, rawDamageBonus: 0,
  postSoakDamageMultiplier: 1, damageSuccessMultiplier: 1, ignoreSoak: false, spiritAggravatedDamage: false, soak: 0, targetId: "t1" };

const orig = {};
let wait, evaluate;
beforeEach(() => {
  for (const k of ["game", "foundry", "Roll", "CONFIG"]) orig[k] = globalThis[k];
  wait = vi.fn();
  evaluate = vi.fn();
  globalThis.game = { actors: { get: () => null }, user: { isGM: false }, i18n: { format: k => k, localize: k => k }, settings: { get: () => 0.5 }, dice3d: { showForRoll: vi.fn() } };
  globalThis.foundry = { applications: { api: { DialogV2: { wait } } } };
  globalThis.Roll = class { constructor(f) { this.formula = f; evaluate(f); this.terms = [{ results: [] }]; } async evaluate() {} };
  globalThis.CONFIG = { sounds: {} };
});
afterEach(() => { for (const k of Object.keys(orig)) globalThis[k] = orig[k]; });

describe("rollDamageStep post-soak mote spend", () => {
  it("card path: asks in a dialog and spends peripheral first", async () => {
    const target = makeTarget();
    wait.mockResolvedValue(3);
    await rollDamageStep({ attack: {}, targetActor: target, inputs, autoApply: false });
    expect(wait).toHaveBeenCalledTimes(1);
    expect(target.spendMotes).toHaveBeenNthCalledWith(1, 2, "peripheral");
    expect(target.spendMotes).toHaveBeenNthCalledWith(2, 1, "personal");
  });

  it("an amount passed in skips the dialog and spends nothing more", async () => {
    const target = makeTarget();
    await rollDamageStep({ attack: {}, targetActor: target, inputs: { ...inputs, postSoakMotesSpent: 2 }, autoApply: false });
    expect(wait).not.toHaveBeenCalled();
    expect(target.spendMotes).not.toHaveBeenCalled();
  });

  it("a passed-in 0 also skips the dialog", async () => {
    await rollDamageStep({ attack: {}, targetActor: makeTarget(), inputs: { ...inputs, postSoakMotesSpent: 0 }, autoApply: false });
    expect(wait).not.toHaveBeenCalled();
  });
});

describe("postSoakOfferFor", () => {
  it("offers when the defender has the charm, a post-soak pool and motes", () => {
    const offer = postSoakOfferFor({ attack: {}, targetActor: makeTarget(), inputs });
    expect(offer).toMatchObject({ rate: 1, periAvail: 2, persAvail: 3, available: 5 });
  });
  it("offers nothing without the charm, motes or a target", () => {
    expect(postSoakOfferFor({ attack: {}, targetActor: makeTarget({ items: [] }), inputs })).toBeNull();
    expect(postSoakOfferFor({ attack: {}, targetActor: makeTarget({ system: { motes: {} } }), inputs })).toBeNull();
    expect(postSoakOfferFor({ attack: {}, targetActor: null, inputs })).toBeNull();
  });
  it("offers nothing when there is no damage to roll", () => {
    expect(postSoakOfferFor({ attack: {}, targetActor: makeTarget(), inputs: { ...inputs, damagePool: 0, soak: 9 } })).toBeNull();
  });
});
