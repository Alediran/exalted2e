import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

const rollPool = vi.fn();
const renderAttackCardContent = vi.fn();
vi.mock("../../module/rolls/exalted-roll.mjs", () => ({
  ExaltedRoll: { rollPool: (...a) => rollPool(...a) },
  renderAttackCardContent: (...a) => renderAttackCardContent(...a),
}));
vi.mock("../../module/documents/item.mjs", () => ({
  evaluateCharmFormula: (formula, _rd, fallback = 0) => (formula === "" || formula == null ? fallback : Number(formula)),
}));

const { resolveKnockbackChain, onKnockdownResistClick } = await import("../../module/combat/knockback.mjs");

const origActors = game.actors;
const origUser = game.user;

const token = (x, y, px = 0, py = 0) => ({
  center: { x, y },
  document: { x: px, y: py, update: vi.fn().mockResolvedValue() },
});

function makeTarget(over = {}) {
  return {
    type: "character", hasPlayerOwner: false,
    system: { attributes: { stamina: { value: 2 }, dexterity: { value: 2 } }, abilities: { resistance: { value: 1 }, athletics: { value: 1 } } },
    getActiveTokens: vi.fn(() => [token(300, 0, 250, 0)]),
    toggleStatusEffect: vi.fn().mockResolvedValue(),
    createEmbeddedDocuments: vi.fn().mockResolvedValue(),
    testUserPermission: vi.fn(() => true),
    ...over,
  };
}
function makeAttacker(over = {}) {
  return { getActiveTokens: vi.fn(() => [token(0, 0)]), getRollData: vi.fn(() => ({})), ...over };
}

function setup({ target = makeTarget(), attacker = makeAttacker(), attack = {} } = {}) {
  game.actors = { get: vi.fn(id => ({ t1: target, a1: attacker })[id]) };
  const message = {
    flags: { exalted2e: { attack: { targetId: "t1", actorId: "a1", ...attack } } },
    update: vi.fn().mockResolvedValue(),
  };
  return { target, attacker, message };
}

beforeEach(() => {
  vi.clearAllMocks();
  rollPool.mockReset();
  renderAttackCardContent.mockReset().mockResolvedValue("<card/>");
  globalThis.canvas = { scene: { grid: { distance: 5 } }, grid: { size: 100 } };
});
afterEach(() => { game.actors = origActors; game.user = origUser; delete globalThis.canvas; });

const resolutionOf = message => message.update.mock.calls[0][0]["flags.exalted2e.attack.knockback"];

describe("resolveKnockbackChain - early exits", () => {
  it("does nothing without an attack flag, target or for NPC targets", async () => {
    await resolveKnockbackChain(undefined, { effectivePool: 9, rawDamage: 9 });
    await resolveKnockbackChain({ flags: {} }, { effectivePool: 9, rawDamage: 9 });
    const noTarget = setup({ attack: { targetId: "" } });
    await resolveKnockbackChain(noTarget.message, { effectivePool: 9, rawDamage: 9 });
    const npc = setup({ target: makeTarget({ type: "npc" }) });
    await resolveKnockbackChain(npc.message, { effectivePool: 9, rawDamage: 9 });
    const missing = setup();
    game.actors.get = vi.fn(() => undefined);
    await resolveKnockbackChain(missing.message, { effectivePool: 9, rawDamage: 9 });
    for (const m of [noTarget, npc, missing]) expect(m.message.update).not.toHaveBeenCalled();
  });

  it("does not persist when nothing fires", async () => {
    const { message, target } = setup();
    await resolveKnockbackChain(message, { effectivePool: 1, rawDamage: 1 });
    expect(message.update).not.toHaveBeenCalled();
    expect(target.createEmbeddedDocuments).not.toHaveBeenCalled();
  });

  it("tolerates being called without damage info", async () => {
    const { message } = setup();
    await resolveKnockbackChain(message);
    expect(message.update).not.toHaveBeenCalled();
  });
});

describe("resolveKnockbackChain - guaranteed knockback", () => {
  const gk = (distanceFormula) => ({ guaranteedKnockback: { enabled: true, distanceFormula } });

  it("moves the target along the attack vector and skips the normal chain", async () => {
    const { message, target } = setup({ attack: gk("10") });
    await resolveKnockbackChain(message, { effectivePool: 1, rawDamage: 3 });
    const tok = target.getActiveTokens.mock.results[0].value[0];
    // attacker (0,0) -> target (300,0): +x, 10 yards * (100/5) px = 200
    expect(tok.document.update).toHaveBeenCalledWith({ x: 450, y: 0 });
    expect(resolutionOf(message)).toEqual({
      fired: true, distance: 10, tokenMoved: true, knockdownPending: false, knockdownResolution: null, stunFired: false });
    expect(target.createEmbeddedDocuments).not.toHaveBeenCalled();
  });

  it("does nothing when the distance resolves to zero, but still skips the normal chain", async () => {
    const { message, target } = setup({ attack: gk("0") });
    await resolveKnockbackChain(message, { effectivePool: 20, rawDamage: 9 });
    expect(message.update).not.toHaveBeenCalled();
    expect(target.createEmbeddedDocuments).not.toHaveBeenCalled();
  });

  it("is skipped when no damage was dealt; with an unknown attacker the normal chain runs instead", async () => {
    const noDamage = setup({ attack: gk("10") });
    await resolveKnockbackChain(noDamage.message, { effectivePool: 1, rawDamage: 0 });
    expect(noDamage.message.update).not.toHaveBeenCalled();
    const noAttacker = setup({ attack: { ...gk("10"), actorId: "" } });
    await resolveKnockbackChain(noAttacker.message, { effectivePool: 1, rawDamage: 5 });
    expect(resolutionOf(noAttacker.message)).toMatchObject({ fired: false, stunFired: true });
  });

  it("reports tokenMoved false when a token is not on the scene, or the scene is absent", async () => {
    const a = setup({ attack: gk("10"), attacker: makeAttacker({ getActiveTokens: vi.fn(() => []) }) });
    await resolveKnockbackChain(a.message, { effectivePool: 1, rawDamage: 5 });
    expect(resolutionOf(a.message).tokenMoved).toBe(false);
    const b = setup({ attack: gk("10") });
    canvas.scene = null;
    await resolveKnockbackChain(b.message, { effectivePool: 1, rawDamage: 5 });
    expect(resolutionOf(b.message).tokenMoved).toBe(false);
  });

  it("handles missing rollData and overlapping tokens", async () => {
    const overlap = setup({ attack: gk("10"), attacker: makeAttacker({ getRollData: undefined, getActiveTokens: vi.fn(() => [token(300, 0)]) }) });
    await resolveKnockbackChain(overlap.message, { effectivePool: 1, rawDamage: 5 });
    expect(resolutionOf(overlap.message).tokenMoved).toBe(false);
  });

  it("falls back to default grid values and survives a failing token update", async () => {
    canvas.grid = undefined;
    canvas.scene = { grid: {} };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const target = makeTarget();
    const tok = token(300, 0, 0, 0);
    tok.document.update.mockRejectedValue(new Error("nope"));
    target.getActiveTokens = vi.fn(() => [tok]);
    const { message } = setup({ target, attack: gk("2") });
    await resolveKnockbackChain(message, { effectivePool: 1, rawDamage: 5 });
    expect(tok.document.update).toHaveBeenCalledWith({ x: 200, y: 0 });
    expect(resolutionOf(message).tokenMoved).toBe(false);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("uses center and document defaults when coordinates are absent", async () => {
    const target = makeTarget({ getActiveTokens: vi.fn(() => [{ center: undefined, document: { update: vi.fn().mockResolvedValue() } }]) });
    const attacker = makeAttacker({ getActiveTokens: vi.fn(() => [{ center: undefined }]) });
    const { message } = setup({ target, attacker, attack: gk("2") });
    await resolveKnockbackChain(message, { effectivePool: 1, rawDamage: 5 });
    expect(resolutionOf(message).tokenMoved).toBe(false);   // both at (0,0): degenerate
  });
});

describe("resolveKnockbackChain - normal chain", () => {
  // target: Sta 2, Res 1 -> knockback needs pool > 3; mobility Dex 2 + Ath 1 = 3; stun needs damage > 2.
  it("knockback that does not outrun mobility moves the token only", async () => {
    const { message, target } = setup();
    await resolveKnockbackChain(message, { effectivePool: 4, rawDamage: 0 });
    expect(resolutionOf(message)).toEqual({ fired: true, distance: 1, tokenMoved: true, knockdownPending: false, knockdownResolution: null, stunFired: false });
    expect(target.toggleStatusEffect).not.toHaveBeenCalled();
    expect(message.update.mock.calls[0][0].content).toBe("<card/>");
    expect(renderAttackCardContent).toHaveBeenCalledWith(expect.objectContaining({ knockback: expect.objectContaining({ fired: true }) }));
  });

  it("knockdown for a player-owned target waits for the player", async () => {
    const { message, target } = setup({ target: makeTarget({ hasPlayerOwner: true }) });
    await resolveKnockbackChain(message, { effectivePool: 15, rawDamage: 0 });
    expect(resolutionOf(message)).toMatchObject({ fired: true, distance: 5, knockdownPending: true, knockdownResolution: null });
    expect(rollPool).not.toHaveBeenCalled();
    expect(target.toggleStatusEffect).not.toHaveBeenCalled();
  });

  it("an NPC-style target rolls its own knockdown resist: pass", async () => {
    rollPool.mockResolvedValue({ successes: 2 });
    const { message, target } = setup();
    await resolveKnockbackChain(message, { effectivePool: 15, rawDamage: 0 });
    expect(rollPool).toHaveBeenCalledWith(target, { pool: 3, flavor: "EX2E.KnockdownResistRoll", category: "physical" });
    expect(resolutionOf(message).knockdownResolution).toBe("passed");
    expect(target.toggleStatusEffect).not.toHaveBeenCalled();
  });

  it("failing the resist knocks the target prone", async () => {
    rollPool.mockResolvedValue({ successes: 1 });
    const { message, target } = setup();
    await resolveKnockbackChain(message, { effectivePool: 15, rawDamage: 0 });
    expect(resolutionOf(message).knockdownResolution).toBe("auto-knocked-down");
    expect(target.toggleStatusEffect).toHaveBeenCalledWith("prone", { active: true });
  });

  it("a missing roll result counts as a failure", async () => {
    rollPool.mockResolvedValue(undefined);
    const { message } = setup();
    await resolveKnockbackChain(message, { effectivePool: 15, rawDamage: 0 });
    expect(resolutionOf(message).knockdownResolution).toBe("auto-knocked-down");
  });

  it("stun applies a refreshable physical penalty and persists even without knockback", async () => {
    const { message, target } = setup();
    await resolveKnockbackChain(message, { effectivePool: 1, rawDamage: 3 });
    const [type, [ae]] = target.createEmbeddedDocuments.mock.calls[0];
    expect(type).toBe("ActiveEffect");
    expect(ae.name).toBe("EX2E.Stunned");
    expect(ae.flags.exalted2e).toEqual({ externalPenalty: { value: 2, type: "physical" }, dvRefreshable: true });
    expect(resolutionOf(message)).toMatchObject({ fired: false, stunFired: true, distance: 0 });
  });

  it("automatic knockdown pends for players and prones others, only with damage and no knockback", async () => {
    const player = setup({ target: makeTarget({ hasPlayerOwner: true }), attack: { automaticKnockdown: true } });
    await resolveKnockbackChain(player.message, { effectivePool: 1, rawDamage: 1 });
    expect(resolutionOf(player.message)).toMatchObject({ knockdownPending: true });
    expect(player.target.toggleStatusEffect).not.toHaveBeenCalled();

    const npcLike = setup({ attack: { automaticKnockdown: true } });
    await resolveKnockbackChain(npcLike.message, { effectivePool: 1, rawDamage: 1 });
    expect(resolutionOf(npcLike.message).knockdownResolution).toBe("auto-knocked-down");
    expect(npcLike.target.toggleStatusEffect).toHaveBeenCalledWith("prone", { active: true });

    const noDamage = setup({ attack: { automaticKnockdown: true } });
    await resolveKnockbackChain(noDamage.message, { effectivePool: 1, rawDamage: 0 });
    expect(noDamage.message.update).not.toHaveBeenCalled();
  });

  it("missing defender stats default to zero", async () => {
    const { message } = setup({ target: makeTarget({ system: undefined }) });
    await resolveKnockbackChain(message, { effectivePool: 3, rawDamage: 0 });
    expect(resolutionOf(message)).toMatchObject({ fired: true, distance: 1 });
  });
});

describe("onKnockdownResistClick", () => {
  const pendingMessage = (target) => {
    game.actors = { get: vi.fn(() => target) };
    return {
      flags: { exalted2e: { attack: { targetId: "t1", knockback: { fired: true, distance: 5, knockdownPending: true } } } },
      update: vi.fn().mockResolvedValue(),
    };
  };

  it("ignores messages with no pending knockdown or no target", async () => {
    await onKnockdownResistClick(undefined);
    await onKnockdownResistClick({ flags: { exalted2e: { attack: { knockback: { knockdownPending: false } } } } });
    const m = pendingMessage(undefined);
    await onKnockdownResistClick(m);
    expect(m.update).not.toHaveBeenCalled();
    expect(rollPool).not.toHaveBeenCalled();
  });

  it("blocks non-owner, non-GM users", async () => {
    const target = makeTarget({ testUserPermission: vi.fn(() => false) });
    const m = pendingMessage(target);
    game.user = { isGM: false };
    await onKnockdownResistClick(m);
    expect(ui.notifications.warn).toHaveBeenCalledWith("EX2E.NotOwnerSocial");
    expect(rollPool).not.toHaveBeenCalled();
  });

  it("lets a GM resolve; passing keeps the target standing", async () => {
    rollPool.mockResolvedValue({ successes: 3 });
    const target = makeTarget({ testUserPermission: vi.fn(() => false) });
    const m = pendingMessage(target);
    game.user = { isGM: true };
    await onKnockdownResistClick(m);
    expect(resolutionOf(m)).toEqual({ fired: true, distance: 5, knockdownPending: false, knockdownResolution: "passed" });
    expect(target.toggleStatusEffect).not.toHaveBeenCalled();
  });

  it("lets an owner resolve; failing knocks the target down", async () => {
    rollPool.mockResolvedValue({ successes: 0 });
    const target = makeTarget();
    const m = pendingMessage(target);
    game.user = { isGM: false };
    await onKnockdownResistClick(m);
    expect(resolutionOf(m).knockdownResolution).toBe("knocked-down");
    expect(target.toggleStatusEffect).toHaveBeenCalledWith("prone", { active: true });
  });
});
