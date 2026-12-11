// tests/live/button-card-start.test.mjs
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const runButtonCardFlow = vi.fn(async () => {});
vi.mock("../../module/live/button-card-flow.mjs", () => ({ runButtonCardFlow: (...a) => runButtonCardFlow(...a) }));
const { startButtonCardFlow, startExhaustionPrompts } = await import("../../module/live/button-card-start.mjs");

const actor = { id: "a1", name: "Ana" };
const makeGame = ({ enabled = true, owners = ["owner", "gm"], gms = ["gm"] } = {}) => {
  const live = { isEnabled: () => enabled, audienceForActors: vi.fn(() => owners), audienceGMs: vi.fn(() => gms) };
  globalThis.game = { user: { id: "me" }, exalted2e: { live } };
  return live;
};
beforeEach(() => runButtonCardFlow.mockClear());
afterEach(() => { delete globalThis.game; });

describe("startButtonCardFlow", () => {
  it("returns false when the setting is off or there is no facade", () => {
    makeGame({ enabled: false });
    expect(startButtonCardFlow({ kind: "flux", data: {}, who: "gm" })).toBe(false);
    globalThis.game = {};
    expect(startButtonCardFlow({ kind: "flux", data: {}, who: "gm" })).toBe(false);
    expect(runButtonCardFlow).not.toHaveBeenCalled();
  });

  it("returns false when nobody connected can answer", () => {
    makeGame({ gms: [] });
    expect(startButtonCardFlow({ kind: "gremlin", data: {}, who: "gm" })).toBe(false);
    makeGame({ owners: [] });
    expect(startButtonCardFlow({ kind: "flurry", data: {}, who: "owners", actor })).toBe(false);
    expect(runButtonCardFlow).not.toHaveBeenCalled();
  });

  it("who: gm prompts the GMs only, toasts them plus this user, passes the fallback, runs detached", () => {
    const live = makeGame();
    const fallback = vi.fn();
    expect(startButtonCardFlow({ kind: "flux", data: { a: 1 }, who: "gm", fallback })).toBe(true);
    expect(live.audienceGMs).toHaveBeenCalled();
    expect(live.audienceForActors).not.toHaveBeenCalled();
    const [deps, input] = runButtonCardFlow.mock.calls[0];
    expect(input).toEqual({ kind: "flux", data: { a: 1 } });
    expect(deps.selfId).toBe("me");
    expect(deps.audiences.prompt).toEqual(["gm"]);
    expect(deps.audiences.all).toEqual(["gm", "me"]);
    expect(deps.fallback).toBe(fallback);
  });

  it("who: owners prompts the actor's owners and the GMs", () => {
    const live = makeGame();
    expect(startButtonCardFlow({ kind: "flurry", data: {}, who: "owners", actor })).toBe(true);
    expect(live.audienceForActors).toHaveBeenCalledWith([actor]);
    expect(runButtonCardFlow.mock.calls[0][0].audiences.prompt).toEqual(["owner", "gm"]);
  });

  it("a crashing flow is logged, not thrown", async () => {
    makeGame();
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    runButtonCardFlow.mockRejectedValueOnce(new Error("x"));
    expect(startButtonCardFlow({ kind: "flux", data: {}, who: "gm" })).toBe(true);
    await Promise.resolve(); await Promise.resolve();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("startButtonCardFlow: blasphemy", () => {
  it("who: gm with no GM connected returns false so the alert card posts", () => {
    makeGame({ gms: [] });
    expect(startButtonCardFlow({ kind: "blasphemy", data: {}, who: "gm" })).toBe(false);
    expect(runButtonCardFlow).not.toHaveBeenCalled();
  });
  it("who: gm prompts the GMs and runs the blasphemy flow", () => {
    makeGame();
    expect(startButtonCardFlow({ kind: "blasphemy", data: { a: 1 }, who: "gm" })).toBe(true);
    expect(runButtonCardFlow.mock.calls[0][1]).toEqual({ kind: "blasphemy", data: { a: 1 } });
  });
});

describe("startExhaustionPrompts", () => {
  const u1 = { id: "u1", name: "Legion" }, u2 = { id: "u2", name: "Rebels" };
  it("starts one exhaustion flow per unit for its owners and the GMs, with no card fallback", () => {
    const live = makeGame();
    startExhaustionPrompts([{ actor: u1, actorId: "tok1", charged: true }, { actor: u2, actorId: "u2", charged: false }]);
    expect(runButtonCardFlow).toHaveBeenCalledTimes(2);
    expect(live.audienceForActors.mock.calls).toEqual([[[u1]], [[u2]]]);
    const [deps1, input1] = runButtonCardFlow.mock.calls[0];
    expect(input1).toEqual({ kind: "exhaustion", data: { actorId: "tok1", actorName: "Legion", charged: true } });
    expect(deps1.fallback).toBeUndefined();
    expect(runButtonCardFlow.mock.calls[1][1].data).toEqual({ actorId: "u2", actorName: "Rebels", charged: false });
  });
  it("a unit with nobody connected to answer is skipped with an info line, not a card; the others still go", () => {
    const live = makeGame();
    live.audienceForActors.mockImplementation(([a]) => (a === u1 ? [] : ["owner"]));
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    startExhaustionPrompts([{ actor: u1, actorId: "u1", charged: false }, { actor: u2, actorId: "u2", charged: false }]);
    expect(runButtonCardFlow).toHaveBeenCalledTimes(1);
    expect(runButtonCardFlow.mock.calls[0][1].data.actorId).toBe("u2");
    expect(info).toHaveBeenCalled();
    info.mockRestore();
  });
  it("does nothing when the setting is off", () => {
    makeGame({ enabled: false });
    startExhaustionPrompts([{ actor: u1, actorId: "u1", charged: false }]);
    expect(runButtonCardFlow).not.toHaveBeenCalled();
  });
});
