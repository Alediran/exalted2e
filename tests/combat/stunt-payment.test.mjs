import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { bankStuntReward, payStuntRewardImmediate, payPendingStuntRewards } from "../../module/combat/stunt-payment.mjs";

function charActor(over = {}) {
  return {
    id: "a1", type: "character", name: "Hero",
    system: {
      motes: { personal: { value: 5, max: 10 }, peripheral: { value: 0, max: 4 } },
      willpower: { value: 3, max: 5 },
      ...over
    },
    update: vi.fn().mockResolvedValue(undefined)
  };
}

let savedCombats;
beforeEach(() => {
  savedCombats = game.combats;
  game.combats = { contents: [] };
  ChatMessage.create.mockClear();
  foundry.applications.handlebars.renderTemplate.mockClear();
});
afterEach(() => { game.combats = savedCombats; });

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

  it("pays immediately out of combat", async () => {
    const actor = charActor();
    await bankStuntReward(actor, { stunt: 1 });
    expect(actor.update).toHaveBeenCalledWith({ "system.motes.personal.value": 7 });
    expect(ChatMessage.create).toHaveBeenCalledTimes(1);
  });

  it("queues onto the combatant flag when in combat", async () => {
    const actor = charActor();
    const setFlag = vi.fn().mockResolvedValue(undefined);
    const getFlag = vi.fn().mockReturnValue([{ stunt: 1, advancesMotivation: false, rewardKind: "motes", sourceMessageId: null }]);
    game.combats = { contents: [{ combatants: { contents: [{ actorId: "other" }, { actorId: "a1", getFlag, setFlag }] } }, { combatants: undefined }] };
    await bankStuntReward(actor, { stunt: 2, advancesMotivation: 1, rewardKind: "willpower", sourceMessageId: "m1" });
    expect(setFlag).toHaveBeenCalledWith("exalted2e", "pendingStuntRewards", [
      { stunt: 1, advancesMotivation: false, rewardKind: "motes", sourceMessageId: null },
      { stunt: 2, advancesMotivation: true, rewardKind: "willpower", sourceMessageId: "m1" }
    ]);
    expect(actor.update).not.toHaveBeenCalled();
  });

  it("starts a fresh queue and normalises unknown reward kinds to motes", async () => {
    const setFlag = vi.fn();
    game.combats = { contents: [{ combatants: { contents: [{ actorId: "a1", getFlag: () => undefined, setFlag }] } }] };
    await bankStuntReward(charActor(), { stunt: 3, rewardKind: "bogus" });
    expect(setFlag.mock.calls[0][2]).toEqual([{ stunt: 3, advancesMotivation: false, rewardKind: "motes", sourceMessageId: null }]);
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

  it("aggregates all pending rewards, updates once, posts card, clears flag", async () => {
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
    expect(actor.update).toHaveBeenCalledWith({ "system.motes.personal.value": 10, "system.motes.peripheral.value": 1 });
    expect(ChatMessage.create).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith({ "flags.exalted2e.-=pendingStuntRewards": null });
  });
});
