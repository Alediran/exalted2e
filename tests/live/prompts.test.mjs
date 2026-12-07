import { describe, it, expect } from "vitest";
import { PromptTracker } from "../../module/live/prompts.mjs";

describe("PromptTracker", () => {
  it("resolves with the first accepted answer", async () => {
    const t = new PromptTracker();
    const p = t.open({ promptId: "p1", flowId: "f1", audience: ["a", "gm"] });
    expect(t.answer("p1", "gm", "defend")).toEqual({ accepted: true, flowId: "f1" });
    await expect(p).resolves.toEqual({ choice: "defend", answeredBy: "gm", cancelled: false });
  });
  it("rejects a second answer", () => {
    const t = new PromptTracker();
    t.open({ promptId: "p1", flowId: "f1", audience: ["a", "gm"] });
    t.answer("p1", "a", "x");
    expect(t.answer("p1", "gm", "y")).toEqual({ accepted: false, reason: "unknown" });
  });
  it("rejects users outside the audience and keeps the prompt open", () => {
    const t = new PromptTracker();
    t.open({ promptId: "p1", flowId: "f1", audience: ["a"] });
    expect(t.answer("p1", "z", "x")).toEqual({ accepted: false, reason: "not-audience" });
    expect(t.isOpen("p1")).toBe(true);
  });
  it("cancelFlow resolves open prompts as cancelled", async () => {
    const t = new PromptTracker();
    const p1 = t.open({ promptId: "p1", flowId: "f1", audience: ["a"] });
    t.open({ promptId: "p2", flowId: "f2", audience: ["a"] });
    expect(t.cancelFlow("f1")).toEqual(["p1"]);
    await expect(p1).resolves.toEqual({ choice: null, answeredBy: null, cancelled: true });
    expect(t.isOpen("p2")).toBe(true);
  });
});
