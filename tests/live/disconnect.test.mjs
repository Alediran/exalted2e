// tests/live/disconnect.test.mjs
import { describe, it, expect } from "vitest";
import { planDisconnect } from "../../module/live/disconnect.mjs";

const modal = (promptId, ownerId, flowId) => ({ id: promptId, event: { ownerId, flowId, prompt: { id: promptId } } });

describe("planDisconnect", () => {
  it("removes prompts of flows the user owns", () => {
    const plan = planDisconnect({
      userId: "u1",
      modals: [modal("p1", "u1", "f1"), modal("p2", "u2", "f2")],
      claims: new Map(),
    });
    expect(plan.removePromptIds).toEqual(["p1"]);
    expect(plan.cancelFlowIds).toEqual([]);
  });
  it("cancels a flow that waits on a step the user claimed", () => {
    const plan = planDisconnect({
      userId: "u3",
      modals: [],
      claims: new Map([["f1", "u3"], ["f2", "u4"]]),
    });
    expect(plan.cancelFlowIds).toEqual(["f1"]);
  });
  it("does nothing for an unrelated user", () => {
    expect(planDisconnect({ userId: "u9", modals: [modal("p1", "u1", "f1")], claims: new Map([["f1", "u2"]]) }))
      .toEqual({ removePromptIds: [], cancelFlowIds: [] });
  });
});
