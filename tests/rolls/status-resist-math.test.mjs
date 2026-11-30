// tests/rolls/status-resist-math.test.mjs
// Pure helpers for the status-resist card (hooks/chat-cards.mjs ".btn-roll-resist").
import { describe, it, expect } from "vitest";
import { resistPoolDice, statusResistOutcome, resistStateKey, pickResistPool } from "../../module/rolls/status-resist-math.mjs";
import { isValidCardStateKey } from "../../module/helpers/card-state.mjs";

describe("resistPoolDice", () => {
  it("keeps a positive whole number", () => {
    expect(resistPoolDice(5)).toBe(5);
  });
  it("rounds decimals down", () => {
    expect(resistPoolDice(4.7)).toBe(4);
  });
  it("turns zero and negative values into 0", () => {
    expect(resistPoolDice(0)).toBe(0);
    expect(resistPoolDice(-3)).toBe(0);
  });
  it("turns values that are not numbers into 0", () => {
    expect(resistPoolDice(undefined)).toBe(0);
    expect(resistPoolDice(null)).toBe(0);
    expect(resistPoolDice("abc")).toBe(0);
    expect(resistPoolDice(NaN)).toBe(0);
  });
  it("accepts numeric strings", () => {
    expect(resistPoolDice("3")).toBe(3);
  });
});

describe("statusResistOutcome", () => {
  it("0 dice fails on its own and applies the status", () => {
    expect(statusResistOutcome({ pool: 0 })).toEqual({ autoFail: true, resisted: false, applyStatus: true });
  });
  it("a negative pool fails on its own", () => {
    expect(statusResistOutcome({ pool: -2, successes: 0 }).autoFail).toBe(true);
  });
  it("ignores successes when there are no dice", () => {
    expect(statusResistOutcome({ pool: 0, successes: 3 })).toEqual({ autoFail: true, resisted: false, applyStatus: true });
  });
  it("an auto-fail with a Crippling negation applies nothing", () => {
    expect(statusResistOutcome({ pool: 0, negatesCrippling: true })).toEqual({ autoFail: true, resisted: false, applyStatus: false });
  });
  it("a roll with 0 successes fails and applies the status", () => {
    expect(statusResistOutcome({ pool: 4, successes: 0 })).toEqual({ autoFail: false, resisted: false, applyStatus: true });
  });
  it("one success resists", () => {
    expect(statusResistOutcome({ pool: 4, successes: 1 })).toEqual({ autoFail: false, resisted: true, applyStatus: false });
  });
  it("a failed roll with a Crippling negation applies nothing", () => {
    expect(statusResistOutcome({ pool: 3, successes: 0, negatesCrippling: true })).toEqual({ autoFail: false, resisted: false, applyStatus: false });
  });
});

describe("resistStateKey", () => {
  it("builds resisted.<actorId>", () => {
    expect(resistStateKey("abc123")).toBe("resisted.abc123");
  });
  it("gives a valid card state key for a Foundry id", () => {
    expect(isValidCardStateKey(resistStateKey("Xy12AbCd34EfGh56"))).toBe(true);
  });
});

describe("pickResistPool", () => {
  it("uses the stored dice, even 0, without evaluating", () => {
    let called = false;
    expect(pickResistPool(0, () => { called = true; return 5; })).toBe(0);
    expect(called).toBe(false);
  });
  it("uses a stored positive count", () => {
    expect(pickResistPool(4, () => 9)).toBe(4);
  });
  it("falls back to evaluate when nothing is stored", () => {
    expect(pickResistPool(undefined, () => 5)).toBe(5);
    expect(pickResistPool(null, () => 3.8)).toBe(3);
    expect(pickResistPool("x", () => -1)).toBe(0);
  });
});
