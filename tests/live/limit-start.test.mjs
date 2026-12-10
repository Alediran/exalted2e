// tests/live/limit-start.test.mjs
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const runLimitFlow = vi.fn(async () => {});
vi.mock("../../module/live/limit-flow.mjs", () => ({ runLimitFlow: (...a) => runLimitFlow(...a) }));
const { startLimitFlow } = await import("../../module/live/limit-start.mjs");

const actor = { id: "a1", name: "Ana" };
const makeGame = ({ enabled = true, audience = ["owner", "gm"] } = {}) => {
  const live = { isEnabled: () => enabled, audienceForActors: vi.fn(() => audience) };
  globalThis.game = { user: { id: "me" }, exalted2e: { live }, i18n: { localize: k => k, format: k => k } };
  return live;
};
beforeEach(() => runLimitFlow.mockClear());
afterEach(() => { delete globalThis.game; });

describe("startLimitFlow", () => {
  it("returns false when the setting is off or there is no facade", () => {
    makeGame({ enabled: false });
    expect(startLimitFlow({ kind: "break", data: {}, actor })).toBe(false);
    globalThis.game = {};
    expect(startLimitFlow({ kind: "break", data: {}, actor })).toBe(false);
    expect(runLimitFlow).not.toHaveBeenCalled();
  });

  it("returns false when nobody connected can answer", () => {
    makeGame({ audience: [] });
    expect(startLimitFlow({ kind: "villainy", data: {}, actor })).toBe(false);
    expect(runLimitFlow).not.toHaveBeenCalled();
  });

  it("prompts the actor's owners and GMs, toasts them plus this user, passes the fallback, runs detached", () => {
    const live = makeGame();
    const fallback = vi.fn();
    expect(startLimitFlow({ kind: "break", data: { a: 1 }, actor, fallback })).toBe(true);
    expect(live.audienceForActors).toHaveBeenCalledWith([actor]);
    const [deps, input] = runLimitFlow.mock.calls[0];
    expect(input).toEqual({ kind: "break", data: { a: 1 } });
    expect(deps.selfId).toBe("me");
    expect(deps.audiences.prompt).toEqual(["owner", "gm"]);
    expect(deps.audiences.all).toEqual(["owner", "gm", "me"]);
    expect(deps.fallback).toBe(fallback);
  });

  it("a crashing flow is logged, not thrown", async () => {
    makeGame();
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    runLimitFlow.mockRejectedValueOnce(new Error("x"));
    expect(startLimitFlow({ kind: "break", data: {}, actor })).toBe(true);
    await Promise.resolve(); await Promise.resolve();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
