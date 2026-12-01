// tests/quench/app-leak-check.test.mjs
import { describe, it, expect } from "vitest";
import { leakedApps, autoOpenedApps, newApps, isDangerousLeak } from "./_helpers/app-leak-check.mjs";

class DialogV2 {
  constructor({ id, rendered, element }) { this.id = id; this.rendered = rendered; this.element = element; this.title = "T"; }
}
class ActorSheet {
  constructor({ id, rendered, element }) { this.id = id; this.rendered = rendered; this.element = element; }
}

describe("leakedApps", () => {
  it("reports an application that was not registered before the test", () => {
    const out = leakedApps([new DialogV2({ id: "d1", rendered: true, element: {} })], new Set());
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ id: "d1", name: "DialogV2", rendered: true, hasElement: true });
  });
  it("reports a new application that lost its element", () => {
    const out = leakedApps([new ActorSheet({ id: "s1", rendered: false, element: null })]);
    expect(out).toHaveLength(1);
    expect(out[0].hasElement).toBe(false);
  });
  it("ignores applications that were registered before the test, even with no element", () => {
    const permanent = new ActorSheet({ id: "nav", rendered: true, element: null });
    const open      = new DialogV2({ id: "d0", rendered: true, element: {} });
    expect(leakedApps([permanent, open], new Set([permanent, open]))).toEqual([]);
  });
  it("matches by object, so a new application that reuses an old id is still reported", () => {
    const oldOne = new DialogV2({ id: "same", rendered: true, element: {} });
    const newOne = new DialogV2({ id: "same", rendered: true, element: {} });
    expect(leakedApps([newOne], new Set([oldOne]))).toHaveLength(1);
  });
  it("handles an empty or missing list", () => {
    expect(leakedApps([])).toEqual([]);
    expect(leakedApps(undefined)).toEqual([]);
  });
});

describe("autoOpenedApps", () => {
  it("picks the dialogs the system opens by itself", () => {
    const join = { id: "ex2e-join-war-dialog" };
    expect(autoOpenedApps([join, { id: "other" }])).toEqual([join]);
  });
  it("handles an empty or missing list", () => {
    expect(autoOpenedApps([])).toEqual([]);
    expect(autoOpenedApps(undefined)).toEqual([]);
  });
});

describe("newApps", () => {
  it("returns the application objects that are not in the before set", () => {
    const a = { id: "a" }, b = { id: "b" };
    expect(newApps([a, b], new Set([a]))).toEqual([b]);
  });
  it("handles an empty or missing list", () => {
    expect(newApps(undefined)).toEqual([]);
  });
});

describe("isDangerousLeak", () => {
  it("is true for an open DialogV2", () => {
    expect(isDangerousLeak({ name: "DialogV2", hasElement: true })).toBe(true);
  });
  it("is true for an application with no element", () => {
    expect(isDangerousLeak({ name: "CharacterSheet", hasElement: false })).toBe(true);
  });
  it("is false for a sheet that is simply still open", () => {
    expect(isDangerousLeak({ name: "CharacterSheet", hasElement: true })).toBe(false);
  });
});
