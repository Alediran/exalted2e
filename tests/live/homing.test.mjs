import { describe, it, expect } from "vitest";
import { canHoming } from "../../module/live/homing.mjs";
import { UndoTracker } from "../../module/live/undo-tracker.mjs";

const homing = { attackerId: "a1", weaponId: "w1", modeIndex: 0, targetId: "t1" };
const entry = { id: "e1", homing };
const actors = new Map([["a1", { testUserPermission: (u, lvl) => u.id === "owner" && lvl === "OWNER" }]]);

describe("canHoming", () => {
  it("is false when the entry has no homing data", () => {
    expect(canHoming({ id: "e1", homing: null }, { user: { isGM: true }, actors })).toBe(false);
    expect(canHoming(null, { user: { isGM: true }, actors })).toBe(false);
  });
  it("lets a GM fire it", () => {
    expect(canHoming(entry, { user: { id: "gm", isGM: true }, actors })).toBe(true);
  });
  it("lets an owner of the attacker fire it, and nobody else", () => {
    expect(canHoming(entry, { user: { id: "owner", isGM: false }, actors })).toBe(true);
    expect(canHoming(entry, { user: { id: "other", isGM: false }, actors })).toBe(false);
  });
  it("is false for a missing attacker actor", () => {
    expect(canHoming({ id: "e1", homing: { ...homing, attackerId: "zz" } }, { user: { id: "owner", isGM: false }, actors })).toBe(false);
  });
  it("is false once the tracker says it was used, even for a GM", () => {
    const tracker = new UndoTracker();
    expect(canHoming(entry, { user: { id: "gm", isGM: true }, actors, tracker })).toBe(true);
    tracker.mark("e1");
    expect(canHoming(entry, { user: { id: "gm", isGM: true }, actors, tracker })).toBe(false);
  });
});
