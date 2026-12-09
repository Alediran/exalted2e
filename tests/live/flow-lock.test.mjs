// tests/live/flow-lock.test.mjs
import { describe, it, expect } from "vitest";
import { FlowLock } from "../../module/live/flow-lock.mjs";
import { charmActivationFields, flowLockFields } from "../../module/live/builders.mjs";

const act = (id, flowId) => ({ id, payload: { undo: { kind: "charm", record: {}, flow: flowId ? { flowId, step: 4, ownerId: "u1" } : undefined } } });

describe("FlowLock", () => {
  it("locks the activations of a flow, and only that flow", () => {
    const lock = new FlowLock();
    lock.track(act("e1", "f1")); lock.track(act("e2", "f2")); lock.track(act("e3"));
    lock.lock("f1");
    expect(lock.isUndone("e1")).toBe(true);
    expect(lock.isUndone("e2")).toBe(false);
    expect(lock.isUndone("e3")).toBe(false);
  });

  it("locks an activation that arrives after the lock", () => {
    const lock = new FlowLock();
    lock.lock("f1");
    lock.track(act("late", "f1"));
    expect(lock.isUndone("late")).toBe(true);
  });

  it("notifies subscribers and clears", () => {
    const lock = new FlowLock();
    let n = 0;
    lock.subscribe(() => { n++; });
    lock.track(act("e1", "f1")); lock.lock("f1");
    expect(n).toBe(1);
    lock.clear();
    expect(lock.isUndone("e1")).toBe(false);
    lock.track(act("e2", "f1"));
    expect(lock.isUndone("e2")).toBe(false);
  });
});

describe("flow fields", () => {
  const t = k => k;
  it("charmActivationFields carries the flow inside undo only when given", () => {
    const base = { charmId: "c", actorId: "a", charmName: "N", actorName: "A", ledger: {} };
    expect(charmActivationFields(base, { audience: ["u"], t }).payload.undo.flow).toBeUndefined();
    const flow = { flowId: "f", step: 5, ownerId: "u1" };
    expect(charmActivationFields({ ...base, flow }, { audience: ["u"], t }).payload.undo.flow).toEqual(flow);
  });

  it("flowLockFields names the flow", () => {
    const f = flowLockFields({ flowId: "f", audience: ["u"], t });
    expect(f).toMatchObject({ type: "flow.lock", flowId: "f", audience: ["u"], payload: { flowId: "f" } });
  });
});
