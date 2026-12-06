import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { isValidCardStateKey, cardStateUpdatePath, isValidCardStateValue, cardActionKey, beginCardAction, endCardAction, canUserSetCardState, applyCardState, setCardState } from "../../module/helpers/card-state.mjs";

describe("isValidCardStateKey", () => {
  it("accepts one or two safe segments", () => {
    expect(isValidCardStateKey("sensing-rolled")).toBe(true);
    expect(isValidCardStateKey("resisted.abc123XYZ")).toBe(true);
    expect(isValidCardStateKey("a_b.c-d")).toBe(true);
  });
  it("rejects empty, deep, or unsafe keys", () => {
    for (const k of ["", "a.b.c", ".a", "a.", "a b", "a/b", "__proto__x.y.z", null, undefined, 5, "x".repeat(65)]) {
      expect(isValidCardStateKey(k)).toBe(false);
    }
  });
  it("rejects prototype keys", () => {
    expect(isValidCardStateKey("__proto__")).toBe(false);
    expect(isValidCardStateKey("constructor")).toBe(false);
    expect(isValidCardStateKey("a.prototype")).toBe(false);
  });
});

describe("cardStateUpdatePath", () => {
  it("builds the flag path", () => {
    expect(cardStateUpdatePath("sensing-rolled")).toBe("flags.exalted2e.cardState.sensing-rolled");
  });
  it("throws on an invalid key", () => {
    expect(() => cardStateUpdatePath("a.b.c")).toThrow();
  });
});

describe("isValidCardStateValue", () => {
  it("accepts booleans, finite numbers, and short strings", () => {
    expect(isValidCardStateValue(true)).toBe(true);
    expect(isValidCardStateValue(3)).toBe(true);
    expect(isValidCardStateValue("ok")).toBe(true);
  });
  it("rejects objects, long strings, and NaN", () => {
    expect(isValidCardStateValue({})).toBe(false);
    expect(isValidCardStateValue("x".repeat(201))).toBe(false);
    expect(isValidCardStateValue(Number.NaN)).toBe(false);
    expect(isValidCardStateValue(null)).toBe(false);
  });
});

describe("in-flight card action guard", () => {
  const prev = globalThis.foundry;
  const state = {};
  beforeEach(() => {
    for (const k of Object.keys(state)) delete state[k];
    globalThis.foundry = { utils: { getProperty: (_m, path) => state[path] } };
  });
  afterEach(() => { globalThis.foundry = prev; });

  it("cardActionKey joins message id and key", () => {
    expect(cardActionKey("m1", "resisted.a1")).toBe("m1:resisted.a1");
  });
  it("begin blocks a second begin until end", () => {
    const msg = { id: "m1" };
    expect(beginCardAction(msg, "sensing-rolled")).toBe(true);
    expect(beginCardAction(msg, "sensing-rolled")).toBe(false);
    endCardAction(msg, "sensing-rolled");
    expect(beginCardAction(msg, "sensing-rolled")).toBe(true);
    endCardAction(msg, "sensing-rolled");
  });
  it("begin refuses when the state is already set", () => {
    state["flags.exalted2e.cardState.done-key"] = true;
    expect(beginCardAction({ id: "m2" }, "done-key")).toBe(false);
  });
  it("different messages do not block each other", () => {
    expect(beginCardAction({ id: "m3" }, "k")).toBe(true);
    expect(beginCardAction({ id: "m4" }, "k")).toBe(true);
    endCardAction({ id: "m3" }, "k");
    endCardAction({ id: "m4" }, "k");
  });
  it("keepUntilSet keeps the entry until applyCardState sees the flag", () => {
    const msg = { id: "m5" };
    expect(beginCardAction(msg, "ks")).toBe(true);
    endCardAction(msg, "ks", { keepUntilSet: true });
    expect(beginCardAction(msg, "ks")).toBe(false);
    state["flags.exalted2e.cardState.ks"] = true;
    const root = { querySelectorAll: () => [{
      dataset: { cardState: "ks" }, classList: { add() {} }, disabled: false,
    }] };
    applyCardState(msg, root);
    state["flags.exalted2e.cardState.ks"] = undefined;
    expect(beginCardAction(msg, "ks")).toBe(true);
    endCardAction(msg, "ks");
  });
  it("a kept entry expires after 10 seconds", () => {
    vi.useFakeTimers();
    try {
      const msg = { id: "m6" };
      expect(beginCardAction(msg, "exp")).toBe(true);
      endCardAction(msg, "exp", { keepUntilSet: true });
      expect(beginCardAction(msg, "exp")).toBe(false);
      vi.advanceTimersByTime(10001);
      expect(beginCardAction(msg, "exp")).toBe(true);
      endCardAction(msg, "exp");
    } finally { vi.useRealTimers(); }
  });
});

describe("canUserSetCardState", () => {
  const yes = () => true;
  const no = () => false;
  it("denies when the user cannot see the message", () => {
    expect(canUserSetCardState({ key: "sensing-rolled", userCanSeeMessage: false, ownsActor: yes })).toBe(false);
  });
  it("allows a free key for a user who can see the message", () => {
    expect(canUserSetCardState({ key: "sensing-rolled", userCanSeeMessage: true, ownsActor: no })).toBe(true);
  });
  it("requires actor ownership for resisted and exhaustion keys", () => {
    for (const k of ["resisted.a1", "exhaustion.a1"]) {
      expect(canUserSetCardState({ key: k, userCanSeeMessage: true, ownsActor: no })).toBe(false);
      expect(canUserSetCardState({ key: k, userCanSeeMessage: true, ownsActor: id => id === "a1" })).toBe(true);
    }
  });
  it("denies an actor key with no actor segment", () => {
    expect(canUserSetCardState({ key: "resisted", userCanSeeMessage: true, ownsActor: yes })).toBe(false);
  });
});

describe("setCardState return value", () => {
  const prevGame = globalThis.game;
  const prevUi = globalThis.ui;
  afterEach(() => { globalThis.game = prevGame; globalThis.ui = prevUi; });
  it("returns true for a direct write, socket for a proxied one, false with no GM", async () => {
    const emitted = [];
    globalThis.ui = { notifications: { warn() {} } };
    globalThis.game = {
      user: { id: "u1" }, i18n: { localize: s => s },
      socket: { emit: (...a) => emitted.push(a) }, users: { activeGM: { id: "gm1" } },
    };
    const owner = { id: "m", canUserModify: () => true, update: async () => {} };
    expect(await setCardState(owner, "k")).toBe(true);
    const other = { id: "m", canUserModify: () => false };
    expect(await setCardState(other, "k")).toBe("socket");
    expect(emitted).toHaveLength(1);
    globalThis.game.users.activeGM = null;
    expect(await setCardState(other, "k")).toBe(false);
  });
});
