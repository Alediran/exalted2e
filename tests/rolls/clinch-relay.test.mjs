// A player attacker cannot write the held combatant: the stamp goes through the active GM.
import { vi, describe, it, expect } from "vitest";
import { canWriteClinch, stampClinchOrRelay, handleStampClinchRequest } from "../../module/rolls/clinch-relay.mjs";

const user = { id: "u1" };
const comb = (id, { can = true, actorOwner = true, parent = { id: "c1" } } = {}) => ({
  id, parent, canUserModify: vi.fn(() => can), actor: { isOwner: actorOwner },
});

describe("canWriteClinch", () => {
  it("is true only when the user can update both combatants and own the held actor", () => {
    expect(canWriteClinch(user, comb("a"), comb("h"))).toBe(true);
    expect(canWriteClinch(user, comb("a"), comb("h", { can: false }))).toBe(false);
    expect(canWriteClinch(user, comb("a", { can: false }), comb("h"))).toBe(false);
    expect(canWriteClinch(user, comb("a"), comb("h", { actorOwner: false }))).toBe(false);
  });
});

describe("stampClinchOrRelay", () => {
  const mk = over => ({ user, activeGM: { id: "gm1" }, controller: comb("a"), held: comb("h"), controlMargin: 3,
    combat: { id: "c1" }, stamp: vi.fn().mockResolvedValue(), emit: vi.fn(), warn: vi.fn(), ...over });

  it("stamps locally when the user can write both", async () => {
    const d = mk();
    expect(await stampClinchOrRelay(d)).toBe("local");
    expect(d.stamp).toHaveBeenCalledWith(d.combat, d.controller, d.held, 3);
    expect(d.emit).not.toHaveBeenCalled();
  });
  it("asks the active GM when the user cannot write", async () => {
    const d = mk({ held: comb("h", { can: false }) });
    expect(await stampClinchOrRelay(d)).toBe("relayed");
    expect(d.stamp).not.toHaveBeenCalled();
    expect(d.emit).toHaveBeenCalledWith({ action: "stampClinch", controllerCombatantId: "a", heldCombatantId: "h", controlMargin: 3, targetGmId: "gm1" });
  });
  it("warns and skips when no GM is active", async () => {
    const d = mk({ held: comb("h", { can: false }), activeGM: null });
    expect(await stampClinchOrRelay(d)).toBe("skipped");
    expect(d.warn).toHaveBeenCalledTimes(1);
    expect(d.emit).not.toHaveBeenCalled();
    expect(d.stamp).not.toHaveBeenCalled();
  });
});

describe("handleStampClinchRequest", () => {
  const payload = { controllerCombatantId: "a", heldCombatantId: "h", controlMargin: 2 };
  it("stamps both combatants of the same combat", async () => {
    const a = comb("a"), h = comb("h");
    const stamp = vi.fn().mockResolvedValue();
    expect(await handleStampClinchRequest(payload, { findCombatant: id => ({ a, h })[id], stamp })).toBe(true);
    expect(stamp).toHaveBeenCalledWith(a.parent, a, h, 2);
  });
  it("ignores a missing combatant or two different combats", async () => {
    const stamp = vi.fn();
    expect(await handleStampClinchRequest(payload, { findCombatant: () => null, stamp })).toBe(false);
    const a = comb("a"), h = comb("h", { parent: { id: "c2" } });
    expect(await handleStampClinchRequest(payload, { findCombatant: id => ({ a, h })[id], stamp })).toBe(false);
    expect(stamp).not.toHaveBeenCalled();
  });
  it("coerces a bad margin to 0", async () => {
    const a = comb("a"), h = comb("h");
    const stamp = vi.fn().mockResolvedValue();
    await handleStampClinchRequest({ ...payload, controlMargin: "x" }, { findCombatant: id => ({ a, h })[id], stamp });
    expect(stamp.mock.calls[0][3]).toBe(0);
  });
});
