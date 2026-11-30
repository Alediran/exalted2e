import { describe, it, expect } from "vitest";
import {
  isValidVillainyPayload,
  isValidSignReversePayload,
  canResolveVillainy,
  canReverseSign,
} from "../../module/helpers/card-proxy.mjs";

const ID_M = "mmmmmmmmmmmmmmmm";
const ID_U = "uuuuuuuuuuuuuuuu";

describe("isValidVillainyPayload", () => {
  it("accepts a good payload", () => {
    expect(isValidVillainyPayload({ messageId: ID_M, userId: ID_U, successes: 0 })).toBe(true);
    expect(isValidVillainyPayload({ messageId: ID_M, userId: ID_U, successes: 4 })).toBe(true);
  });
  it("rejects bad ids and bad successes", () => {
    expect(isValidVillainyPayload(null)).toBe(false);
    expect(isValidVillainyPayload({ messageId: "short", userId: ID_U, successes: 1 })).toBe(false);
    expect(isValidVillainyPayload({ messageId: ID_M, userId: "bad id!", successes: 1 })).toBe(false);
    expect(isValidVillainyPayload({ messageId: ID_M, userId: ID_U, successes: -1 })).toBe(false);
    expect(isValidVillainyPayload({ messageId: ID_M, userId: ID_U, successes: 1.5 })).toBe(false);
    expect(isValidVillainyPayload({ messageId: ID_M, userId: ID_U, successes: "2" })).toBe(false);
  });
});

describe("isValidSignReversePayload", () => {
  it("accepts a good payload", () => {
    expect(isValidSignReversePayload({ messageId: ID_M, userId: ID_U })).toBe(true);
  });
  it("rejects missing or bad ids", () => {
    expect(isValidSignReversePayload(undefined)).toBe(false);
    expect(isValidSignReversePayload({ messageId: ID_M })).toBe(false);
    expect(isValidSignReversePayload({ messageId: "x", userId: ID_U })).toBe(false);
  });
});

describe("canResolveVillainy", () => {
  const rec = (extra = {}) => ({ actorId: "a", pool: 4, stunt: 1, rolled: false, ...extra });
  const good = { userOwnsActor: true, successes: 3 };

  it("accepts a fresh card, an owner and a legal count", () => {
    expect(canResolveVillainy(rec(), good)).toEqual({ ok: true });
  });
  it("rejects a missing record", () => {
    expect(canResolveVillainy(null, good)).toEqual({ ok: false, reason: "no-record" });
  });
  it("rejects a card that is already rolled", () => {
    expect(canResolveVillainy(rec({ rolled: true }), good)).toEqual({ ok: false, reason: "already-rolled" });
  });
  it("rejects a user who does not own the actor", () => {
    expect(canResolveVillainy(rec(), { ...good, userOwnsActor: false })).toEqual({ ok: false, reason: "not-owner" });
  });
  it("caps successes at 2 per die of pool plus stunt", () => {
    expect(canResolveVillainy(rec(), { ...good, successes: 10 })).toEqual({ ok: true });
    expect(canResolveVillainy(rec(), { ...good, successes: 11 })).toEqual({ ok: false, reason: "bad-successes" });
  });
  it("rejects negative or non-integer successes", () => {
    expect(canResolveVillainy(rec(), { ...good, successes: -1 }).ok).toBe(false);
    expect(canResolveVillainy(rec(), { ...good, successes: 0.5 }).ok).toBe(false);
  });
  it("treats an empty pool as one die", () => {
    expect(canResolveVillainy(rec({ pool: 0, stunt: 0 }), { ...good, successes: 2 })).toEqual({ ok: true });
    expect(canResolveVillainy(rec({ pool: 0, stunt: 0 }), { ...good, successes: 3 })).toEqual({ ok: false, reason: "bad-successes" });
  });
});

describe("canReverseSign", () => {
  const rec = (extra = {}) => ({ actorId: "a", itemId: "i", reversed: false, ...extra });
  const good = { userOwnsActor: true, itemExists: true };

  it("accepts an active card, an owner and an existing item", () => {
    expect(canReverseSign(rec(), good)).toEqual({ ok: true });
  });
  it("rejects a missing record", () => {
    expect(canReverseSign(undefined, good)).toEqual({ ok: false, reason: "no-record" });
  });
  it("rejects a card that is already reversed", () => {
    expect(canReverseSign(rec({ reversed: true }), good)).toEqual({ ok: false, reason: "already-reversed" });
  });
  it("rejects a user who does not own the actor", () => {
    expect(canReverseSign(rec(), { ...good, userOwnsActor: false })).toEqual({ ok: false, reason: "not-owner" });
  });
  it("rejects a missing item", () => {
    expect(canReverseSign(rec(), { ...good, itemExists: false })).toEqual({ ok: false, reason: "no-item" });
  });
});
