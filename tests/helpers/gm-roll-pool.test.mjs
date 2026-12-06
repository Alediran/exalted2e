import { describe, it, expect } from "vitest";
import {
  hasActorRolled,
  isPendingFresh,
  canRecordPoolRoll,
  appendPoolRoll,
  maxPoolSuccesses,
  isValidPoolRollPayload
} from "../../module/helpers/gm-roll-pool.mjs";

const ID_A = "aaaaaaaaaaaaaaaa";
const ID_B = "bbbbbbbbbbbbbbbb";
const ID_M = "mmmmmmmmmmmmmmmm";
const ID_U = "uuuuuuuuuuuuuuuu";

const record = (rolls = [], extra = {}) => ({
  description: "Climb",
  traits:      ["strength", "athletics"],
  traitLabels: ["Strength", "Athletics"],
  traitList:   "Strength + Athletics",
  difficulty:  2,
  rolls,
  ...extra
});
const good = { actorId: ID_A, userOwnsActor: true, successes: 3, maxSuccesses: 10 };

describe("hasActorRolled", () => {
  it("is false for a card with no rolls", () => {
    expect(hasActorRolled(record(), ID_A)).toBe(false);
  });
  it("is true when the actor already has a row", () => {
    const rec = record([{ actorId: ID_A, actorName: "A", successes: 1, pass: false }]);
    expect(hasActorRolled(rec, ID_A)).toBe(true);
  });
  it("ignores rows of other actors", () => {
    expect(hasActorRolled(record([{ actorId: ID_B }]), ID_A)).toBe(false);
  });
  it("is false for a missing record or an empty actor id", () => {
    expect(hasActorRolled(null, ID_A)).toBe(false);
    expect(hasActorRolled(record([{ actorId: ID_A }]), "")).toBe(false);
  });
});

describe("canRecordPoolRoll", () => {
  it("accepts a first roll by an owner", () => {
    expect(canRecordPoolRoll(record(), good)).toEqual({ ok: true });
  });
  it("rejects a missing record", () => {
    expect(canRecordPoolRoll(undefined, good)).toEqual({ ok: false, reason: "no-record" });
  });
  it("rejects a missing actor id", () => {
    expect(canRecordPoolRoll(record(), { ...good, actorId: "" })).toEqual({ ok: false, reason: "no-actor" });
  });
  it("rejects a user who does not own the actor", () => {
    expect(canRecordPoolRoll(record(), { ...good, userOwnsActor: false })).toEqual({ ok: false, reason: "not-owner" });
  });
  it("rejects a second roll by the same actor", () => {
    const rec = record([{ actorId: ID_A, actorName: "A", successes: 2, pass: true }]);
    expect(canRecordPoolRoll(rec, good)).toEqual({ ok: false, reason: "already-rolled" });
  });
  it("accepts a different actor after one actor rolled", () => {
    const rec = record([{ actorId: ID_B, actorName: "B", successes: 2, pass: true }]);
    expect(canRecordPoolRoll(rec, good)).toEqual({ ok: true });
  });
  it("rejects an actor that is not on the card's list when the card has a list", () => {
    expect(canRecordPoolRoll(record([], { actorIds: [ID_B] }), good)).toEqual({ ok: false, reason: "not-listed" });
  });
  it("accepts a listed actor", () => {
    expect(canRecordPoolRoll(record([], { actorIds: [ID_A, ID_B] }), good)).toEqual({ ok: true });
  });
  it("rejects successes that are not a whole number in range", () => {
    for (const successes of [-1, 1.5, "3", NaN, 11, null]) {
      expect(canRecordPoolRoll(record(), { ...good, successes })).toEqual({ ok: false, reason: "bad-successes" });
    }
  });
  it("accepts zero successes and successes equal to the cap", () => {
    expect(canRecordPoolRoll(record(), { ...good, successes: 0 })).toEqual({ ok: true });
    expect(canRecordPoolRoll(record(), { ...good, successes: 10 })).toEqual({ ok: true });
  });
});

describe("isPendingFresh", () => {
  it("is true inside the window", () => { expect(isPendingFresh(1000, 5000, 10000)).toBe(true); });
  it("is false at or past the window", () => { expect(isPendingFresh(1000, 11000, 10000)).toBe(false); });
  it("is false for a missing timestamp", () => { expect(isPendingFresh(undefined, 5000, 10000)).toBe(false); });
});

describe("maxPoolSuccesses", () => {
  it("allows two successes per die", () => {
    expect(maxPoolSuccesses(5)).toBe(10);
  });
  it("treats an empty pool as one die, like the roll does", () => {
    expect(maxPoolSuccesses(0)).toBe(2);
    expect(maxPoolSuccesses(undefined)).toBe(2);
  });
});

describe("appendPoolRoll", () => {
  it("adds a pass row when successes meet the difficulty", () => {
    const out = appendPoolRoll(record(), { actorId: ID_A, actorName: "A", successes: 2 });
    expect(out.rolls).toEqual([{ actorId: ID_A, actorName: "A", successes: 2, pass: true }]);
  });
  it("adds a fail row below the difficulty", () => {
    const out = appendPoolRoll(record(), { actorId: ID_A, actorName: "A", successes: 1 });
    expect(out.rolls[0].pass).toBe(false);
  });
  it("uses difficulty 1 when the card has none", () => {
    const rec = record();
    delete rec.difficulty;
    expect(appendPoolRoll(rec, { actorId: ID_A, actorName: "A", successes: 1 }).rolls[0].pass).toBe(true);
  });
  it("keeps the other card fields and does not change the input", () => {
    const rec = record([{ actorId: ID_B, actorName: "B", successes: 0, pass: false }]);
    const out = appendPoolRoll(rec, { actorId: ID_A, actorName: "A", successes: 3 });
    expect(out.traitList).toBe("Strength + Athletics");
    expect(out.rolls).toHaveLength(2);
    expect(rec.rolls).toHaveLength(1);
  });
});

describe("isValidPoolRollPayload", () => {
  const payload = { messageId: ID_M, actorId: ID_A, userId: ID_U, successes: 2 };
  it("accepts a well-formed payload", () => {
    expect(isValidPoolRollPayload(payload)).toBe(true);
  });
  it("rejects a missing or wrong-shaped id", () => {
    expect(isValidPoolRollPayload({ ...payload, messageId: undefined })).toBe(false);
    expect(isValidPoolRollPayload({ ...payload, actorId: "short" })).toBe(false);
    expect(isValidPoolRollPayload({ ...payload, userId: 1234567890123456 })).toBe(false);
  });
  it("rejects bad successes", () => {
    expect(isValidPoolRollPayload({ ...payload, successes: -1 })).toBe(false);
    expect(isValidPoolRollPayload({ ...payload, successes: "2" })).toBe(false);
  });
  it("rejects a non-object", () => {
    expect(isValidPoolRollPayload(null)).toBe(false);
    expect(isValidPoolRollPayload("x")).toBe(false);
  });
});
