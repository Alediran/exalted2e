import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { bankStuntReward, resolveThreeDieStunt, payStuntRewardImmediate, payPendingStuntRewards } from "../../module/combat/stunt-payment.mjs";

function charActor(over = {}) {
  return {
    id: "a1", type: "character", name: "Hero",
    system: {
      motes: { personal: { value: 5, max: 10 }, peripheral: { value: 0, max: 4 } },
      willpower: { value: 3, max: 5 },
      ...over
    },
    update: vi.fn().mockResolvedValue(undefined),
    setFlag: vi.fn().mockResolvedValue(undefined),
    effects: [],
    createEmbeddedDocuments: vi.fn().mockResolvedValue([]),
    deleteEmbeddedDocuments: vi.fn().mockResolvedValue([])
  };
}

const inCombat = (actorId = "a1", extra = {}) => {
  game.combats = { contents: [{ combatants: { contents: [{ actorId, getFlag: () => undefined, ...extra }] } }] };
};
const pendingEffect = (record, id = "e1") => ({
  id, update: vi.fn().mockResolvedValue(undefined), flags: { exalted2e: { stuntReward: record } }
});

let savedCombats;
beforeEach(() => {
  savedCombats = game.combats;
  game.combats = { contents: [] };
  ChatMessage.create.mockClear();
  foundry.applications.handlebars.renderTemplate.mockClear();
});
afterEach(() => { game.combats = savedCombats; });

describe("resolveThreeDieStunt", () => {
  it("stores the XP award and gives no refund when the player picks XP", async () => {
    const actor = charActor();
    expect(await resolveThreeDieStunt(actor, { stunt: 3 }, async () => "xp")).toBe("xp");
    expect(actor.setFlag).toHaveBeenCalledWith("exalted2e", "xpStuntPending", true);
    expect(actor.update).not.toHaveBeenCalled();
  });
  it("pays the refund when the player picks the refund", async () => {
    const actor = charActor();
    expect(await resolveThreeDieStunt(actor, { stunt: 3 }, async () => "refund")).toBe("refund");
    expect(actor.setFlag).not.toHaveBeenCalled();
    expect(actor.update).toHaveBeenCalled();
  });
  it("keeps the refund as a pending effect when in combat, even off turn", async () => {
    const actor = charActor();
    inCombat();
    await resolveThreeDieStunt(actor, { stunt: 3 }, async () => "refund");
    expect(actor.createEmbeddedDocuments).toHaveBeenCalledWith("ActiveEffect", [expect.objectContaining({
      flags: { exalted2e: { stuntReward: expect.objectContaining({ stunt: 3 }), dvRefreshable: true } }
    })]);
    expect(actor.update).not.toHaveBeenCalled();
  });
});

describe("bankStuntReward", () => {
  it("ignores missing/non-character actors and sub-1 stunts", async () => {
    const spy = vi.fn();
    await bankStuntReward(null, { stunt: 2 });
    await bankStuntReward({ type: "npc", update: spy }, { stunt: 2 });
    await bankStuntReward(charActor(), null);
    await bankStuntReward(charActor(), { stunt: 0 });
    await bankStuntReward(charActor(), { stunt: "x" });
    expect(spy).not.toHaveBeenCalled();
    expect(ChatMessage.create).not.toHaveBeenCalled();
  });

  it("a three-die stunt does not pay right away and does not wait for the prompt", async () => {
    const actor = charActor();
    await bankStuntReward(actor, { stunt: 3 });
    expect(actor.update).not.toHaveBeenCalled();
    expect(actor.setFlag).not.toHaveBeenCalled();
  });

  it("pays immediately out of combat", async () => {
    const actor = charActor();
    await bankStuntReward(actor, { stunt: 1 });
    expect(actor.update).toHaveBeenCalledWith({ "system.motes.personal.value": 7 });
    expect(ChatMessage.create).toHaveBeenCalledTimes(1);
  });

  it("creates a pending stunt effect (not a payment) when in combat", async () => {
    const actor = charActor();
    inCombat();
    await bankStuntReward(actor, { stunt: 2, advancesMotivation: 1, rewardKind: "willpower", sourceMessageId: "m1" });
    const [kind, [data]] = actor.createEmbeddedDocuments.mock.calls[0];
    expect(kind).toBe("ActiveEffect");
    expect(data.flags.exalted2e.dvRefreshable).toBe(true);
    expect(data.flags.exalted2e.stuntReward).toEqual({ stunt: 2, advancesMotivation: true, rewardKind: "willpower", sourceMessageId: "m1" });
    expect(actor.update).not.toHaveBeenCalled();
  });

  it("normalises unknown reward kinds to motes", async () => {
    const actor = charActor();
    inCombat();
    await bankStuntReward(actor, { stunt: 2, rewardKind: "bogus" });
    expect(actor.createEmbeddedDocuments.mock.calls[0][1][0].flags.exalted2e.stuntReward.rewardKind).toBe("motes");
  });

  it("a higher stunt replaces the pending one, a lower or equal one does not", async () => {
    const actor = charActor();
    const eff = pendingEffect({ stunt: 2, advancesMotivation: false, rewardKind: "motes" });
    actor.effects = [eff];
    inCombat();
    await bankStuntReward(actor, { stunt: 1 });
    await bankStuntReward(actor, { stunt: 2 });
    expect(eff.update).not.toHaveBeenCalled();
    await bankStuntReward(actor, { stunt: 2, advancesMotivation: true });
    expect(eff.update).toHaveBeenCalledTimes(1);
    expect(actor.createEmbeddedDocuments).not.toHaveBeenCalled();
  });

  it("works when game.combats is absent", async () => {
    game.combats = undefined;
    const actor = charActor();
    await bankStuntReward(actor, { stunt: 1 });
    expect(actor.update).toHaveBeenCalled();
  });
});

describe("payStuntRewardImmediate", () => {
  it("no-ops for bad actor or stunt < 1", async () => {
    await payStuntRewardImmediate(null, { stunt: 1 });
    await payStuntRewardImmediate({ type: "npc" }, { stunt: 1 });
    await payStuntRewardImmediate(charActor(), undefined);
    expect(ChatMessage.create).not.toHaveBeenCalled();
  });

  it("2-die willpower reward goes to willpower; waste reported in the card context", async () => {
    const actor = charActor({ willpower: { value: 5, max: 5 } });
    await payStuntRewardImmediate(actor, { stunt: 2, rewardKind: "willpower" });
    expect(actor.update).not.toHaveBeenCalled();
    const ctx = foundry.applications.handlebars.renderTemplate.mock.calls[0][1];
    expect(ctx.hasWaste).toBe(true);
    expect(ctx.wastedWillpower).toBe(1);
    expect(ctx.actorName).toBe("Hero");
  });

  it("overflowing motes spill into peripheral and willpower rider applies", async () => {
    const actor = charActor({ motes: { personal: { value: 9, max: 10 }, peripheral: { value: 1, max: 4 } } });
    await payStuntRewardImmediate(actor, { stunt: 3, advancesMotivation: true });
    expect(actor.update).toHaveBeenCalledWith({
      "system.motes.personal.value": 10,
      "system.motes.peripheral.value": 4,
      "system.willpower.value": 4
    });
  });

  it("tolerates actors without mote/willpower data", async () => {
    const actor = { type: "character", name: "Bare", system: {}, update: vi.fn() };
    await payStuntRewardImmediate(actor, { stunt: 1 });
    expect(actor.update).not.toHaveBeenCalled();
    expect(ChatMessage.create).toHaveBeenCalled();
  });
});

describe("payPendingStuntRewards", () => {
  it("no-ops without combatant or with empty/invalid flag", async () => {
    await payPendingStuntRewards(null);
    await payPendingStuntRewards({ getFlag: () => [], update: vi.fn() });
    await payPendingStuntRewards({ getFlag: () => undefined, update: vi.fn() });
    const upd = vi.fn();
    await payPendingStuntRewards({ getFlag: () => "bad", update: upd });
    expect(upd).not.toHaveBeenCalled();
  });

  it("drops a stale flag on a non-character combatant", async () => {
    const update = vi.fn();
    await payPendingStuntRewards({ getFlag: () => [{ stunt: 1 }], actor: { type: "npc" }, update });
    expect(update).toHaveBeenCalledWith({ "flags.exalted2e.-=pendingStuntRewards": null });
    expect(ChatMessage.create).not.toHaveBeenCalled();
    const update2 = vi.fn();
    await payPendingStuntRewards({ getFlag: () => [{ stunt: 1 }], actor: null, update: update2 });
    expect(update2).toHaveBeenCalledTimes(1);
  });

  it("pays only the single highest pending stunt, deletes the effect, posts one card", async () => {
    const actor = charActor();
    actor.effects = [pendingEffect({ stunt: 2, advancesMotivation: false, rewardKind: "motes" })];
    await payPendingStuntRewards({ actor, getFlag: () => undefined, update: vi.fn() });
    expect(actor.update).toHaveBeenCalledTimes(1);
    expect(actor.update).toHaveBeenCalledWith({ "system.motes.personal.value": 9 });
    expect(ChatMessage.create).toHaveBeenCalledTimes(1);
    expect(actor.deleteEmbeddedDocuments).toHaveBeenCalledWith("ActiveEffect", ["e1"]);
  });

  it("errata example: 1-die, 1-die and 2-die stunts pay once, as the 2-die (4 motes)", async () => {
    const actor = charActor();
    actor.effects = [pendingEffect({ stunt: 1 }, "a"), pendingEffect({ stunt: 2, rewardKind: "motes" }, "b")];
    await payPendingStuntRewards({ actor, getFlag: () => undefined, update: vi.fn() });
    expect(actor.update).toHaveBeenCalledWith({ "system.motes.personal.value": 9 });
    expect(ChatMessage.create).toHaveBeenCalledTimes(1);
  });

  it("still pays an old combatant flag (highest only) and clears it", async () => {
    const actor = charActor();
    const update = vi.fn();
    await payPendingStuntRewards({
      actor, update,
      getFlag: () => [
        { stunt: 1, advancesMotivation: false, rewardKind: "motes" },
        { stunt: 2, advancesMotivation: false, rewardKind: "motes" }
      ]
    });
    expect(actor.update).toHaveBeenCalledTimes(1);
    expect(actor.update).toHaveBeenCalledWith({ "system.motes.personal.value": 9 });
    expect(update).toHaveBeenCalledWith({ "flags.exalted2e.-=pendingStuntRewards": null });
  });
});
