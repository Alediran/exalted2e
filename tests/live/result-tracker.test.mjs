import { describe, it, expect } from "vitest";
import { ResultTracker } from "../../module/live/result-tracker.mjs";

describe("ResultTracker", () => {
  it("resolves a waiting caller when the result arrives", async () => {
    const r = new ResultTracker();
    const p = r.await("f1", "attack.defend", { timeoutMs: 0 });
    expect(r.deliver("f1", "attack.defend", { value: { ok: 1 } })).toBe(true);
    expect(await p).toEqual({ value: { ok: 1 }, error: null });
  });
  it("buffers a result that arrives before the wait", async () => {
    const r = new ResultTracker();
    expect(r.deliver("f1", "s", { value: 7 })).toBe(false);
    expect(await r.await("f1", "s", { timeoutMs: 0 })).toEqual({ value: 7, error: null });
  });
  it("carries an error and defaults a missing value to null", async () => {
    const r = new ResultTracker();
    const p = r.await("f1", "s", { timeoutMs: 0 });
    r.deliver("f1", "s", { error: "boom" });
    expect(await p).toEqual({ value: null, error: "boom" });
  });
  it("keeps steps and flows apart", async () => {
    const r = new ResultTracker();
    const a = r.await("f1", "a", { timeoutMs: 0 });
    const b = r.await("f2", "a", { timeoutMs: 0 });
    r.deliver("f2", "a", { value: "two" });
    r.deliver("f1", "a", { value: "one" });
    expect((await a).value).toBe("one");
    expect((await b).value).toBe("two");
  });
  it("times out", async () => {
    const calls = [];
    const timers = { set: (fn, ms) => { calls.push(ms); fn(); return 1; }, clear: () => {} };
    const r = new ResultTracker();
    expect(await r.await("f1", "s", { timeoutMs: 50, timers })).toEqual({ timedOut: true });
    expect(calls).toEqual([50]);
  });
  it("works with the default timers (browser setTimeout throws when called as a method)", async () => {
    const r = new ResultTracker();
    const p = r.await("f1", "s", { timeoutMs: 5000 });
    r.deliver("f1", "s", { value: 1 });
    expect((await p).value).toBe(1);
  });
  it("cancelFlow resolves waiting callers as cancelled and drops buffered results", async () => {
    const r = new ResultTracker();
    const p = r.await("f1", "s", { timeoutMs: 0 });
    r.deliver("f1", "other", { value: 1 });
    expect(r.cancelFlow("f1")).toBe(1);
    expect(await p).toEqual({ cancelled: true });
    // the buffered result for f1 is gone, so a new wait does not see it
    const q = r.await("f1", "other", { timeoutMs: 0 });
    r.deliver("f1", "other", { value: 2 });
    expect((await q).value).toBe(2);
  });
});
