// fireHoming with the GM claim: fires only when the claim is granted.
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

const rollAttack = vi.fn(async () => {});
vi.mock("../../module/rolls/exalted-roll.mjs", () => ({ ExaltedRoll: { rollAttack: (...a) => rollAttack(...a) } }));
const { fireHoming } = await import("../../module/live/homing.mjs");
const { UndoTracker } = await import("../../module/live/undo-tracker.mjs");

const homing = { attackerId: "a1", weaponId: "w1", modeIndex: 0, targetId: "t1" };
const entry = { id: "e1", homing };
const origUser = game.user, origActors = game.actors;

function makeLive(claim) {
  return {
    homingUsed: new UndoTracker(),
    homingClaims: claim ? { claim } : undefined,
    audienceForActors: () => ["gm"],
    emit: vi.fn(async () => {}),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  game.user = { id: "u1", isGM: true };
  game.actors = new Map([["a1", {}], ["t1", {}]]);
  ui.notifications.warn = vi.fn();
});
afterEach(() => { game.user = origUser; game.actors = origActors; });

describe("fireHoming claim", () => {
  it("fires when the claim is granted, marks the entry and emits homing.done", async () => {
    const live = makeLive(vi.fn(async () => true));
    expect(await fireHoming(entry, { live })).toBe(true);
    expect(live.homingClaims.claim).toHaveBeenCalledWith("e1");
    expect(live.homingUsed.isUndone("e1")).toBe(true);
    expect(live.emit).toHaveBeenCalledWith(expect.objectContaining({ type: "homing.done" }));
    expect(rollAttack).toHaveBeenCalledOnce();
  });
  it("does not fire, mark or emit when the claim is denied, and shows the used notice", async () => {
    const live = makeLive(vi.fn(async () => false));
    expect(await fireHoming(entry, { live })).toBe(false);
    expect(rollAttack).not.toHaveBeenCalled();
    expect(live.emit).not.toHaveBeenCalled();
    expect(live.homingUsed.isUndone("e1")).toBe(false);
    expect(ui.notifications.warn).toHaveBeenCalledWith("EX2E.LiveHomingUsed");
  });
  it("uses only the local tracker when the facade has no claims", async () => {
    const live = makeLive(null);
    expect(await fireHoming(entry, { live })).toBe(true);
    expect(await fireHoming(entry, { live })).toBe(false);
    expect(rollAttack).toHaveBeenCalledOnce();
  });
  it("does not even ask for a claim once the local tracker says used", async () => {
    const live = makeLive(vi.fn(async () => true));
    live.homingUsed.mark("e1");
    expect(await fireHoming(entry, { live })).toBe(false);
    expect(live.homingClaims.claim).not.toHaveBeenCalled();
  });
});
