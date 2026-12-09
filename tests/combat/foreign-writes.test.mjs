// A player answering an ephemeral step can only update actors they own. Writes to other actors go
// through the active GM, like addOnslaught.
import { vi, describe, it, expect } from "vitest";
import { isForeignActor, runOnOwner, handleActorOpRequest, ACTOR_OPS } from "../../module/combat/foreign-writes.mjs";

const mine = { id: "a1", isOwner: true };
const theirs = { id: "a2", isOwner: false };
const gm = { id: "gm1" };

describe("isForeignActor", () => {
  it("is true only when isOwner is explicitly false", () => {
    expect(isForeignActor(theirs)).toBe(true);
    expect(isForeignActor(mine)).toBe(false);
    expect(isForeignActor({ id: "x" })).toBe(false);   // a fake without isOwner stays local
    expect(isForeignActor(null)).toBe(false);
  });
});

describe("runOnOwner", () => {
  const mk = (actor, over = {}) => ({
    actor, op: "recoverMotes", args: { amount: 2, pool: "personal" }, actorKey: actor.id,
    local: vi.fn().mockResolvedValue("done"), activeGM: gm, emit: vi.fn(), warn: vi.fn(), ...over,
  });
  it("runs locally on an owned actor and returns the result", async () => {
    const d = mk(mine);
    expect(await runOnOwner(d)).toBe("done");
    expect(d.emit).not.toHaveBeenCalled();
  });
  it("asks the active GM for a foreign actor", async () => {
    const d = mk(theirs);
    expect(await runOnOwner(d)).toBeNull();
    expect(d.local).not.toHaveBeenCalled();
    expect(d.emit).toHaveBeenCalledWith({ action: "actorOp", op: "recoverMotes", actorKey: "a2", args: { amount: 2, pool: "personal" }, targetGmId: "gm1" });
  });
  it("warns and skips when no GM is active", async () => {
    const d = mk(theirs, { activeGM: null });
    expect(await runOnOwner(d)).toBeNull();
    expect(d.warn).toHaveBeenCalledTimes(1);
    expect(d.emit).not.toHaveBeenCalled();
    expect(d.local).not.toHaveBeenCalled();
  });
});

describe("handleActorOpRequest", () => {
  const actor = () => ({
    recoverMotes: vi.fn(), addOverdriveMotes: vi.fn(), receiveWillpower: vi.fn(), healDamage: vi.fn(),
    applyCharmTargetEffect: vi.fn(), createEmbeddedDocuments: vi.fn(), _fireRecoveryEvent: vi.fn(),
  });
  const run = (payload, a, extra = {}) => handleActorOpRequest(payload, { resolveActor: k => (k === "a2" ? a : (extra[k] ?? null)) });

  it("runs each whitelisted op on the resolved actor", async () => {
    const a = actor();
    await run({ op: "recoverMotes", actorKey: "a2", args: { amount: 3, pool: "peripheral" } }, a);
    expect(a.recoverMotes).toHaveBeenCalledWith(3, "peripheral");
    await run({ op: "addOverdriveMotes", actorKey: "a2", args: { amount: 2 } }, a);
    expect(a.addOverdriveMotes).toHaveBeenCalledWith(2);
    await run({ op: "receiveWillpower", actorKey: "a2", args: { amount: 1 } }, a);
    expect(a.receiveWillpower).toHaveBeenCalledWith(1);
    await run({ op: "healDamage", actorKey: "a2", args: { amount: 2 } }, a);
    expect(a.healDamage).toHaveBeenCalledWith(2);
    await run({ op: "applyCharmTargetEffect", actorKey: "a2", args: { effect: { x: 1 } } }, a);
    expect(a.applyCharmTargetEffect).toHaveBeenCalledWith({ x: 1 });
    await run({ op: "createEffects", actorKey: "a2", args: { effects: [{ name: "n" }] } }, a);
    expect(a.createEmbeddedDocuments).toHaveBeenCalledWith("ActiveEffect", [{ name: "n" }]);
  });
  it("fireRecoveryEvent resolves the target actor by key", async () => {
    const a = actor(), t = { id: "t9" };
    await run({ op: "fireRecoveryEvent", actorKey: "a2", args: { event: "onAttackSuccess", targetKey: "t9" } }, a, { t9: t });
    expect(a._fireRecoveryEvent).toHaveBeenCalledWith("onAttackSuccess", t, 0);
    await run({ op: "fireRecoveryEvent", actorKey: "a2", args: { event: "onAllyAttacked", damageLevels: 4 } }, a);
    expect(a._fireRecoveryEvent).toHaveBeenLastCalledWith("onAllyAttacked", null, 4);
  });
  it("rejects an unknown op, a missing actor, and bad arguments", async () => {
    const a = actor();
    expect(await run({ op: "delete", actorKey: "a2", args: {} }, a)).toBe(false);
    expect(await run({ op: "recoverMotes", actorKey: "zz", args: { amount: 1, pool: "personal" } }, a)).toBe(false);
    expect(await run({ op: "recoverMotes", actorKey: "a2", args: { amount: -1, pool: "personal" } }, a)).toBe(false);
    expect(await run({ op: "recoverMotes", actorKey: "a2", args: { amount: 1, pool: "evil" } }, a)).toBe(false);
    expect(await run({ op: "fireRecoveryEvent", actorKey: "a2", args: { event: "drop" } }, a)).toBe(false);
    expect(await run(null, a)).toBe(false);
    expect(a.recoverMotes).not.toHaveBeenCalled();
    expect(a._fireRecoveryEvent).not.toHaveBeenCalled();
  });
  it("exposes the op names", () => {
    expect(Object.keys(ACTOR_OPS).sort()).toEqual(["addOverdriveMotes", "applyCharmTargetEffect", "createEffects", "fireRecoveryEvent", "healDamage", "receiveWillpower", "recoverMotes"]);
  });
});
