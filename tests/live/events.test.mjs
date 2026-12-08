import { describe, it, expect } from "vitest";
import { buildEvent, isValidEvent } from "../../module/live/events.mjs";

const ids = () => { let n = 0; return () => `id${++n}`; };

describe("buildEvent", () => {
  it("fills defaults and freezes the result", () => {
    const e = buildEvent({ type: "roll.done", audience: ["u1", "u1", "u2"] }, { idFn: ids(), now: () => 5 });
    expect(e.id).toBe("id1");
    expect(e.flowId).toBe("id2");
    expect(e.ts).toBe(5);
    expect(e.family).toBe("system");
    expect(e.audience).toEqual(["u1", "u2"]);
    expect(e.display).toEqual({ title: "roll.done", lines: [], icon: "" });
    expect(e.prompt).toBeNull();
    expect(e.ownerId).toBe("");
    expect(Object.isFrozen(e)).toBe(true);
  });
  it("keeps given display, flowId and ownerId", () => {
    const e = buildEvent({ type: "t", audience: ["u1"], flowId: "f", ownerId: "u1", display: { title: "T", lines: ["a"], icon: "fa-dice" } }, { idFn: ids() });
    expect(e.flowId).toBe("f");
    expect(e.ownerId).toBe("u1");
    expect(e.display).toEqual({ title: "T", lines: ["a"], icon: "fa-dice" });
  });
  it("normalises a prompt and gives it an id", () => {
    const e = buildEvent({ type: "t", audience: ["u1"], prompt: { header: "H", choices: [{ id: 1, label: "A" }] } }, { idFn: ids() });
    expect(e.prompt).toEqual({ id: "id1", header: "H", step: "", choices: [{ id: "1", label: "A" }] });
  });
  it("throws without a type", () => {
    expect(() => buildEvent({ audience: ["u1"] })).toThrow(/type/);
  });
  it("throws with an empty audience", () => {
    expect(() => buildEvent({ type: "t", audience: [] })).toThrow(/audience/);
  });
  it("throws for a prompt with no choices", () => {
    expect(() => buildEvent({ type: "t", audience: ["u1"], prompt: { choices: [] } })).toThrow(/choice/);
  });
});

describe("isValidEvent", () => {
  it("accepts built events and rejects junk", () => {
    expect(isValidEvent(buildEvent({ type: "t", audience: ["u1"] }))).toBe(true);
    expect(isValidEvent(null)).toBe(false);
    expect(isValidEvent({ type: "t" })).toBe(false);
  });
});

describe("buildEvent prompt step", () => {
  it("keeps the step key on a prompt and defaults it to an empty string", () => {
    const withStep = buildEvent({ type: "t", audience: ["u1"], prompt: { step: "attack.defend", choices: [{ id: "a", label: "A" }] } }, { idFn: ids() });
    expect(withStep.prompt.step).toBe("attack.defend");
    const without = buildEvent({ type: "t", audience: ["u1"], prompt: { choices: [{ id: "a", label: "A" }] } }, { idFn: ids() });
    expect(without.prompt.step).toBe("");
  });
});
