import { describe, it, expect, vi } from "vitest";
import { LiveBus } from "../../module/live/bus.mjs";

describe("LiveBus", () => {
  it("delivers to type subscribers and wildcard subscribers", async () => {
    const bus = new LiveBus();
    const a = vi.fn(), all = vi.fn();
    bus.on("roll.done", a);
    bus.on("*", all);
    await bus.emit({ type: "roll.done" });
    await bus.emit({ type: "other" });
    expect(a).toHaveBeenCalledTimes(1);
    expect(all).toHaveBeenCalledTimes(2);
  });
  it("unsubscribes", async () => {
    const bus = new LiveBus();
    const fn = vi.fn();
    const off = bus.on("x", fn);
    off();
    await bus.emit({ type: "x" });
    expect(fn).not.toHaveBeenCalled();
  });
  it("keeps going when a handler throws", async () => {
    const bus = new LiveBus();
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const ok = vi.fn();
    bus.on("x", () => { throw new Error("boom"); });
    bus.on("x", ok);
    await bus.emit({ type: "x" });
    expect(ok).toHaveBeenCalled();
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});
