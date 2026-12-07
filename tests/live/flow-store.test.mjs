import { describe, it, expect, vi } from "vitest";
import { FlowStore } from "../../module/live/flow-store.mjs";

const mk = () => { let n = 0; return new FlowStore({ idFn: () => `f${++n}` }); };

describe("FlowStore", () => {
  it("creates and gets a flow", () => {
    const s = mk();
    const f = s.create({ ownerUserId: "u1", family: "attack" });
    expect(f).toMatchObject({ id: "f1", ownerUserId: "u1", family: "attack", status: "open", state: {} });
    expect(s.get("f1")).toBe(f);
  });
  it("updates state of an open flow", () => {
    const s = mk();
    s.create({ ownerUserId: "u1" });
    s.update("f1", { hit: true });
    s.update("f1", { dmg: 3 });
    expect(s.get("f1").state).toEqual({ hit: true, dmg: 3 });
  });
  it("end removes the flow", () => {
    const s = mk();
    s.create({ ownerUserId: "u1" });
    s.end("f1");
    expect(s.get("f1")).toBeNull();
    expect(s.size).toBe(0);
  });
  it("cancel runs handlers once and removes the flow", () => {
    const s = mk();
    const h = vi.fn();
    s.onCancel(h);
    s.create({ ownerUserId: "u1" });
    expect(s.cancel("f1", "x")).toBe(true);
    expect(s.cancel("f1")).toBe(false);
    expect(h).toHaveBeenCalledTimes(1);
    expect(h.mock.calls[0][0]).toMatchObject({ id: "f1", status: "cancelled", reason: "x" });
    expect(s.get("f1")).toBeNull();
  });
  it("update on an unknown flow returns null", () => {
    expect(mk().update("nope", {})).toBeNull();
  });
  it("cancelByOwner cancels only that owner's flows", () => {
    const s = mk();
    s.create({ ownerUserId: "u1" });
    s.create({ ownerUserId: "u2" });
    s.create({ ownerUserId: "u1" });
    expect(s.cancelByOwner("u1")).toEqual(["f1", "f3"]);
    expect(s.size).toBe(1);
  });
});
