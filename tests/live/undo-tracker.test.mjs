// tests/live/undo-tracker.test.mjs
import { describe, it, expect } from "vitest";
import { UndoTracker } from "../../module/live/undo-tracker.mjs";

describe("UndoTracker", () => {
  it("tracks undone event ids", () => {
    const u = new UndoTracker();
    expect(u.isUndone("e1")).toBe(false);
    u.mark("e1");
    expect(u.isUndone("e1")).toBe(true);
    expect(u.isUndone("e2")).toBe(false);
  });
  it("notifies subscribers once per new id and can unsubscribe", () => {
    const u = new UndoTracker();
    let n = 0;
    const off = u.subscribe(() => { n++; });
    u.mark("e1"); u.mark("e1");
    expect(n).toBe(1);
    off();
    u.mark("e2");
    expect(n).toBe(1);
  });
  it("clear forgets everything", () => {
    const u = new UndoTracker();
    u.mark("e1"); u.clear();
    expect(u.isUndone("e1")).toBe(false);
  });
});
