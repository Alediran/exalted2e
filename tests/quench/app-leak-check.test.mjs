// tests/quench/app-leak-check.test.mjs
import { describe, it, expect } from "vitest";
import { leakedApps } from "./_helpers/app-leak-check.mjs";

class DialogV2 {
  constructor({ id, rendered, element }) { this.id = id; this.rendered = rendered; this.element = element; this.title = "T"; }
}
class ActorSheet {
  constructor({ id, rendered, element }) { this.id = id; this.rendered = rendered; this.element = element; }
}

describe("leakedApps", () => {
  it("reports a rendered DialogV2", () => {
    const out = leakedApps([new DialogV2({ id: "d1", rendered: true, element: {} })]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ id: "d1", name: "DialogV2", hasElement: true });
  });
  it("reports any application that has no element", () => {
    const out = leakedApps([new ActorSheet({ id: "s1", rendered: false, element: null })]);
    expect(out).toHaveLength(1);
    expect(out[0].hasElement).toBe(false);
  });
  it("ignores an open sheet that has an element", () => {
    expect(leakedApps([new ActorSheet({ id: "s1", rendered: true, element: {} })])).toEqual([]);
  });
  it("ignores a closed dialog that kept its element out of the registry", () => {
    expect(leakedApps([new DialogV2({ id: "d1", rendered: false, element: {} })])).toEqual([]);
  });
  it("handles an empty or missing list", () => {
    expect(leakedApps([])).toEqual([]);
    expect(leakedApps(undefined)).toEqual([]);
  });
});
