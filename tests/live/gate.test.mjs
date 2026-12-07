// tests/live/gate.test.mjs
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { presentOrLegacy, liveAudience, showDice } from "../../module/live/gate.mjs";

const setGame = g => { globalThis.game = g; };

describe("presentOrLegacy", () => {
  afterEach(() => { delete globalThis.game; });

  it("runs legacy and returns its value when there is no facade", async () => {
    setGame({ exalted2e: {} });
    const out = await presentOrLegacy(() => { throw new Error("must not build"); }, async () => "msg");
    expect(out).toBe("msg");
  });
  it("runs legacy and returns its value when the setting is off", async () => {
    setGame({ exalted2e: { live: { isEnabled: () => false, emit: () => { throw new Error("no"); } } } });
    expect(await presentOrLegacy(() => ({}), async () => "msg")).toBe("msg");
  });
  it("emits the built fields and skips legacy when the setting is on", async () => {
    const emitted = [];
    setGame({ exalted2e: { live: { isEnabled: () => true, emit: async f => { emitted.push(f); } } } });
    let legacy = 0;
    const out = await presentOrLegacy(() => ({ type: "x" }), async () => { legacy++; return "msg"; });
    expect(out).toBeNull();
    expect(emitted).toEqual([{ type: "x" }]);
    expect(legacy).toBe(0);
  });
  it("falls back to legacy when emit throws", async () => {
    setGame({ exalted2e: { live: { isEnabled: () => true, emit: async () => { throw new Error("boom"); } } } });
    expect(await presentOrLegacy(() => ({}), async () => "msg")).toBe("msg");
  });
});

describe("presentOrLegacy beforeEmit", () => {
  afterEach(() => { delete globalThis.game; });
  it("awaits beforeEmit with the fields before emitting, only when on", async () => {
    const order = [];
    setGame({ exalted2e: { live: { isEnabled: () => true, emit: async () => { order.push("emit"); } } } });
    await presentOrLegacy(() => ({ a: 1 }), async () => "msg",
      { beforeEmit: async f => { await Promise.resolve(); order.push(`before:${f.a}`); } });
    expect(order).toEqual(["before:1", "emit"]);
  });
  it("skips beforeEmit when the setting is off", async () => {
    let called = 0;
    setGame({ exalted2e: { live: { isEnabled: () => false } } });
    await presentOrLegacy(() => ({}), async () => "msg", { beforeEmit: async () => { called++; } });
    expect(called).toBe(0);
  });
});

describe("showDice", () => {
  afterEach(() => { delete globalThis.game; });
  it("does nothing without Dice So Nice", async () => {
    setGame({ user: { id: "me" } });
    await expect(showDice({}, ["me"])).resolves.toBeUndefined();
  });
  it("calls showForRoll with the roll, the user, sync on and the audience", async () => {
    const calls = [];
    setGame({ user: { id: "me" }, dice3d: { showForRoll: async (...a) => { calls.push(a); } } });
    const roll = { id: "r" };
    await showDice(roll, ["me", "gm"]);
    expect(calls).toEqual([[roll, { id: "me" }, true, ["me", "gm"], false]]);
  });
  it("swallows an animation error", async () => {
    setGame({ user: { id: "me" }, dice3d: { showForRoll: async () => { throw new Error("x"); } } });
    await expect(showDice({}, ["me"])).resolves.toBeUndefined();
  });
});

describe("liveAudience", () => {
  afterEach(() => { delete globalThis.game; });
  it("adds the current user to the facade audience without duplicates", () => {
    setGame({ user: { id: "me" }, exalted2e: { live: { audienceForActors: () => ["gm", "me"] } } });
    expect(liveAudience([{}])).toEqual(["gm", "me"]);
    setGame({ user: { id: "me" }, exalted2e: { live: { audienceForActors: () => ["gm"] } } });
    expect(liveAudience([{}])).toEqual(["gm", "me"]);
  });
});
