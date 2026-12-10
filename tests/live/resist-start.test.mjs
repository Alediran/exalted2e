// tests/live/resist-start.test.mjs
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const runResistFlow = vi.fn(async () => {});
vi.mock("../../module/live/resist-flow.mjs", () => ({ runResistFlow: (...a) => runResistFlow(...a) }));
const { startResistFlow } = await import("../../module/live/resist-start.mjs");

const actor = { id: "t1", name: "Bob" };
const makeGame = ({ enabled = true, audience = ["owner", "gm"] } = {}) => {
  const live = {
    isEnabled: () => enabled,
    audienceForActors: vi.fn(() => audience),
  };
  globalThis.game = {
    user: { id: "me" },
    exalted2e: { live },
    i18n: { localize: k => k, format: k => k },
  };
  return live;
};

beforeEach(() => runResistFlow.mockClear());
afterEach(() => { delete globalThis.game; });

describe("startResistFlow", () => {
  it("returns false and starts nothing when the setting is off", () => {
    makeGame({ enabled: false });
    expect(startResistFlow({ kind: "status", data: {}, actor })).toBe(false);
    expect(runResistFlow).not.toHaveBeenCalled();
  });

  it("returns false when there is no facade", () => {
    globalThis.game = {};
    expect(startResistFlow({ kind: "status", data: {}, actor })).toBe(false);
  });

  it("returns false when nobody connected can answer (no owner and no GM)", () => {
    makeGame({ audience: [] });
    expect(startResistFlow({ kind: "hazard", data: {}, actor })).toBe(false);
    expect(runResistFlow).not.toHaveBeenCalled();
  });

  it("prompts only the actor's owners and GMs, shows toasts to them plus this user, and runs detached", () => {
    const live = makeGame();
    const data = { status: "Poison" };
    expect(startResistFlow({ kind: "status", data, actor })).toBe(true);
    expect(live.audienceForActors).toHaveBeenCalledWith([actor]);
    expect(runResistFlow).toHaveBeenCalledOnce();
    const [deps, input] = runResistFlow.mock.calls[0];
    expect(input).toEqual({ kind: "status", data });
    expect(deps.live).toBe(live);
    expect(deps.selfId).toBe("me");
    expect(deps.audiences.prompt).toEqual(["owner", "gm"]);
    expect(deps.audiences.all).toEqual(["owner", "gm", "me"]);
  });

  it("does not repeat this user when it is already in the prompt audience", () => {
    makeGame({ audience: ["me", "gm"] });
    startResistFlow({ kind: "hazard", data: {}, actor });
    expect(runResistFlow.mock.calls[0][0].audiences.all).toEqual(["me", "gm"]);
  });

  it("a crashing flow is logged, not thrown", async () => {
    makeGame();
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    runResistFlow.mockRejectedValueOnce(new Error("x"));
    expect(startResistFlow({ kind: "status", data: {}, actor })).toBe(true);
    await Promise.resolve(); await Promise.resolve();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
