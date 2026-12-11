import { describe, it, expect, vi } from "vitest";
import { SessionLog, logEntryFromEvent } from "../../module/live/log.mjs";

describe("SessionLog", () => {
  it("lists newest first", () => {
    const l = new SessionLog();
    l.push({ id: "1" }); l.push({ id: "2" });
    expect(l.entries().map(e => e.id)).toEqual(["2", "1"]);
  });
  it("keeps only the last `capacity` entries", () => {
    const l = new SessionLog({ capacity: 3 });
    for (let i = 1; i <= 5; i++) l.push({ id: String(i) });
    expect(l.entries().map(e => e.id)).toEqual(["5", "4", "3"]);
  });
  it("defaults to 200", () => {
    const l = new SessionLog();
    for (let i = 0; i < 250; i++) l.push({ id: String(i) });
    expect(l.entries().length).toBe(200);
  });
  it("notifies subscribers on push and clear, and unsubscribes", () => {
    const l = new SessionLog();
    const fn = vi.fn();
    const off = l.subscribe(fn);
    l.push({ id: "1" }); l.clear();
    expect(fn).toHaveBeenCalledTimes(2);
    off(); l.push({ id: "2" });
    expect(fn).toHaveBeenCalledTimes(2);
  });
});

describe("SessionLog#update", () => {
  it("replaces the entry in place with a new frozen entry and notifies", () => {
    const l = new SessionLog(); const fn = vi.fn(); l.subscribe(fn);
    l.push({ id: "1", title: "A", lines: [] }); l.push({ id: "2", title: "B" }); fn.mockClear();
    expect(l.update("1", { lines: ["x"] })).toBe(true);
    expect(l.entries().map(e => e.id)).toEqual(["2", "1"]);
    const e = l.entries()[1];
    expect(e).toMatchObject({ id: "1", title: "A", lines: ["x"] });
    expect(Object.isFrozen(e)).toBe(true);
    expect(fn).toHaveBeenCalledTimes(1);
  });
  it("returns false and notifies nobody for an unknown id", () => {
    const l = new SessionLog(); const fn = vi.fn(); l.subscribe(fn);
    expect(l.update("nope", { title: "x" })).toBe(false);
    expect(fn).not.toHaveBeenCalled();
  });
});

describe("logEntryFromEvent", () => {
  it("keeps only display fields", () => {
    const e = { id: "e", ts: 9, flowId: "f", family: "roll", type: "roll.done", display: { title: "T", lines: ["a"], icon: "i" }, payload: { big: 1 } };
    expect(logEntryFromEvent(e)).toEqual({ id: "e", ts: 9, flowId: "f", family: "roll", type: "roll.done", title: "T", lines: ["a"], icon: "i", undo: null, homing: null });
  });
  it("a log entry from an event keeps its undo data", () => {
    const undo = { kind: "charm", record: { charmId: "c1" } };
    const entry = logEntryFromEvent({ id: "e1", ts: 1, flowId: "f", family: "charm", type: "charm.activated",
      display: { title: "T", lines: [], icon: "" }, payload: { undo } });
    expect(entry.undo).toEqual(undo);
    const none = logEntryFromEvent({ id: "e2", ts: 1, flowId: "f", family: "roll", type: "roll.done",
      display: { title: "T", lines: [], icon: "" }, payload: {} });
    expect(none.undo).toBeNull();
  });
});
