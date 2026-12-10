import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

const postNotice = vi.fn().mockResolvedValue();
vi.mock("../../module/helpers/notice-cards.mjs", () => ({ postNotice: (...a) => postNotice(...a) }));

const pickTargetActor = vi.fn();
vi.mock("../../module/helpers/targeting.mjs", () => ({ pickTargetActor: (...a) => pickTargetActor(...a) }));

const ghostSummonFlow = vi.fn().mockResolvedValue();
vi.mock("../../module/ui/ghost-summon-flow.mjs", () => ({ ghostSummonFlow: (...a) => ghostSummonFlow(...a) }));
const demonSummonFlow = vi.fn().mockResolvedValue();
vi.mock("../../module/ui/demon-summon-flow.mjs", () => ({ demonSummonFlow: (...a) => demonSummonFlow(...a) }));

const { sorceryHandler, postCastChatCard, interruptShaping, emitInterruptShaping, _createSpellEffectAe } =
  await import("../../module/combat/multi-tick-sorcery.mjs");

const render = () => foundry.applications.handlebars.renderTemplate;

function makeActor(over = {}) {
  return {
    id: "a1", name: "Mage",
    system: { willpower: { value: 3, max: 6 } },
    items: { get: vi.fn() },
    effects: { get: vi.fn() },
    recoverMotes: vi.fn().mockResolvedValue(),
    update: vi.fn().mockResolvedValue(),
    createEmbeddedDocuments: vi.fn().mockResolvedValue([]),
    testUserPermission: vi.fn().mockReturnValue(false),
    ...over,
  };
}
function makeCombatant({ actor = makeActor(), action, tick = 7 } = {}) {
  return {
    id: "c1", actor,
    flags: { exalted2e: { multiTickAction: action } },
    parent: { currentTick: tick },
    update: vi.fn().mockResolvedValue(),
    unsetFlag: vi.fn().mockResolvedValue(),
  };
}
function makeSpell(over = {}) {
  return {
    id: "sp1", name: "Fire Dart", uuid: "Item.sp1", img: "dart.png",
    system: { tradition: "sorcery", circle: 1, duration: "instant", description: "<p>Boom</p>", ...over.system },
    effects: { size: 0, contents: [] },
    ...over.top,
  };
}
const sorceryAction = (state = {}) => ({ actionKey: "sorcery", state: { spellId: "sp1", spellName: "Fire Dart", ...state } });

let liveActors;
beforeEach(() => {
  postNotice.mockClear(); pickTargetActor.mockReset();
  ghostSummonFlow.mockClear(); demonSummonFlow.mockClear();
  render().mockClear(); ChatMessage.create.mockClear(); ui.notifications.info.mockClear(); ui.notifications.warn.mockClear();
  liveActors = new Set(["a1"]);
  game.actors.has = id => liveActors.has(id);
  game.user = { isGM: false, targets: { first: () => null } };
  game.users = [];
  game.socket = { emit: vi.fn() };
  globalThis.CONST.CHAT_MESSAGE_STYLES = { OTHER: 0 };
});
afterEach(() => {
  delete game.actors.has; delete game.users; delete game.socket;
  delete globalThis.CONST.CHAT_MESSAGE_STYLES;
  game.user = { isGM: false, targets: { first: () => null } };
});

describe("sorceryHandler.getBadgeText", () => {
  it("shows shaping progress while shape actions remain", () => {
    const t = sorceryHandler.getBadgeText({ state: { spellName: "Fire Dart", completedShapeActions: 1, totalShapeActions: 3 } });
    expect(t).toContain("EX2E.SorceryShaping");
    expect(t).toContain('"completed":1');
    expect(t).toContain('"total":3');
  });
  it("shows ready-to-cast when complete, with a dash for a missing spell name", () => {
    expect(sorceryHandler.getBadgeText({ state: { spellName: "Fire Dart", completedShapeActions: 2, totalShapeActions: 2 } }))
      .toContain("EX2E.SorceryReadyToCast");
    expect(sorceryHandler.getBadgeText({})).toContain("—");
    expect(sorceryHandler.getBadgeText(undefined)).toContain("EX2E.SorceryReadyToCast");
  });
  it("onTick is a no-op", () => {
    expect(sorceryHandler.onTick({}, {}, {})).toBeUndefined();
  });
});

describe("sorceryHandler.onCommitOther", () => {
  it("continue: bumps completedShapeActions and keeps the action", async () => {
    const c = makeCombatant({ action: sorceryAction({ completedShapeActions: 1, totalShapeActions: 3 }) });
    const r = await sorceryHandler.onCommitOther(c, c.flags.exalted2e.multiTickAction,
      { actionKey: "sorceryShape", spellId: "sp1" }, null);
    expect(c.update).toHaveBeenCalledWith({ "flags.exalted2e.multiTickAction.state.completedShapeActions": 2 });
    expect(r).toEqual({ clearAction: false, applyAbortPenalty: false });
    expect(ChatMessage.create).not.toHaveBeenCalled();
  });

  it("continue: counts from 0 when no shape action is recorded", async () => {
    const c = makeCombatant({ action: sorceryAction({ totalShapeActions: 2 }) });
    await sorceryHandler.onCommitOther(c, c.flags.exalted2e.multiTickAction, { actionKey: "sorceryShape", spellId: "sp1" }, null);
    expect(c.update).toHaveBeenCalledWith({ "flags.exalted2e.multiTickAction.state.completedShapeActions": 1 });
  });

  it("cast: posts the cast card with the committed ledger and clears the action", async () => {
    const spell = makeSpell();
    const actor = makeActor({ items: { get: id => (id === "sp1" ? spell : undefined) } });
    const action = sorceryAction({ completedShapeActions: 2, totalShapeActions: 2,
      motesFromPrimary: 6, motesFromSecondary: 2, primaryPool: "personal", secondaryPool: "peripheral", wpCommitted: 1 });
    const c = makeCombatant({ actor, action });
    const r = await sorceryHandler.onCommitOther(c, action, { actionKey: "sorceryCast", spellId: "sp1" }, null);
    expect(r).toEqual({ clearAction: true, applyAbortPenalty: false });
    expect(render().mock.calls[0][1]).toMatchObject({ actorName: "Mage", spellName: "Fire Dart", motesSpent: 8, wpSpent: 1,
      motePoolLabel: "EX2E.MotesPersonalShort" });
    const flag = ChatMessage.create.mock.calls[0][0].flags.exalted2e.spellCast;
    expect(flag).toMatchObject({ actorId: "a1", spellId: "sp1", motesFromPrimary: 6, motesFromSecondary: 2,
      primaryPool: "personal", secondaryPool: "peripheral", wpCommitted: 1, reversed: false });
  });

  it("cast with no recorded ledger defaults to peripheral/personal and zero costs", async () => {
    const spell = makeSpell();
    const actor = makeActor({ items: { get: () => spell } });
    const action = sorceryAction({ completedShapeActions: 1, totalShapeActions: 1 });
    await sorceryHandler.onCommitOther(makeCombatant({ actor, action }), action, { actionKey: "sorceryCast", spellId: "sp1" }, null);
    const flag = ChatMessage.create.mock.calls[0][0].flags.exalted2e.spellCast;
    expect(flag).toMatchObject({ motesFromPrimary: 0, motesFromSecondary: 0, primaryPool: "peripheral", secondaryPool: "personal", wpCommitted: 0 });
  });

  it("cast stamps the spell-effect AE for a lasting spell", async () => {
    const spell = makeSpell({ system: { duration: "scene" } });
    const actor = makeActor({ items: { get: () => spell } });
    const action = sorceryAction({ completedShapeActions: 1, totalShapeActions: 1 });
    await sorceryHandler.onCommitOther(makeCombatant({ actor, action }), action, { actionKey: "sorceryCast", spellId: "sp1" }, null);
    expect(actor.createEmbeddedDocuments).toHaveBeenCalledWith("ActiveEffect", [expect.objectContaining({ name: "Fire Dart" })]);
  });

  it("cast with a missing spell warns and posts nothing", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const actor = makeActor({ items: { get: () => undefined } });
    const action = sorceryAction({ completedShapeActions: 1, totalShapeActions: 1 });
    const r = await sorceryHandler.onCommitOther(makeCombatant({ actor, action }), action, { actionKey: "sorceryCast", spellId: "sp1" }, null);
    expect(r.clearAction).toBe(true);
    expect(ChatMessage.create).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("interrupt (a different pending action): refunds, clears, and clears the action", async () => {
    const actor = makeActor();
    const action = sorceryAction({ motesFromPrimary: 3, wpCommitted: 1 });
    const c = makeCombatant({ actor, action });
    const r = await sorceryHandler.onCommitOther(c, action, { actionKey: "attack" }, null);
    expect(r).toEqual({ clearAction: true, applyAbortPenalty: false });
    expect(actor.recoverMotes).toHaveBeenCalledWith(3, "peripheral");
    expect(c.unsetFlag).toHaveBeenCalledWith("exalted2e", "multiTickAction");
  });

  it("interrupt on a flurry commit", async () => {
    const c = makeCombatant({ action: sorceryAction() });
    const r = await sorceryHandler.onCommitOther(c, c.flags.exalted2e.multiTickAction, null, { actions: 2 });
    expect(r.clearAction).toBe(true);
    expect(postNotice).toHaveBeenCalledWith("shapingInterrupted", expect.any(Object), expect.any(Object));
  });

  it("noop (no pending, no flurry): leaves state alone", async () => {
    const c = makeCombatant({ action: sorceryAction() });
    const r = await sorceryHandler.onCommitOther(c, c.flags.exalted2e.multiTickAction, null, null);
    expect(r).toEqual({ clearAction: false, applyAbortPenalty: false });
    expect(c.update).not.toHaveBeenCalled();
    expect(postNotice).not.toHaveBeenCalled();
  });
});

describe("sorceryHandler.onAbort", () => {
  it("tears down the shaping and clears the action", async () => {
    const actor = makeActor();
    const action = sorceryAction({ motesFromPrimary: 2 });
    const c = makeCombatant({ actor, action });
    expect(await sorceryHandler.onAbort(c, action, null)).toEqual({ clearAction: true });
    expect(actor.recoverMotes).toHaveBeenCalledWith(2, "peripheral");
  });

  it("with the combat already deleted, writes nothing to the combatant", async () => {
    const actor = makeActor();
    const action = sorceryAction({ motesFromPrimary: 2 });
    const c = makeCombatant({ actor, action });
    await sorceryHandler.onAbort(c, action, null, { combatDeleted: true });
    expect(c.unsetFlag).not.toHaveBeenCalled();
    expect(c.update).not.toHaveBeenCalled();
    expect(actor.recoverMotes).toHaveBeenCalled();
  });
});

describe("postCastChatCard", () => {
  it("warns and posts nothing without an actor or spell", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await postCastChatCard(null, makeSpell(), {});
    await postCastChatCard(makeActor(), null, {});
    expect(ChatMessage.create).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it.each([
    ["necromancy", 2, "EX2E.TraditionNecromancy", "EX2E.CircleLabyrinth"],
    ["weaving",    1, "EX2E.TraditionWeaving",    "EX2E.CircleManMachine"],
    ["sorcery",    3, "EX2E.TraditionSorcery",    "EX2E.CircleSolar"],
    ["sorcery",    9, "EX2E.TraditionSorcery",    "EX2E.CircleTerrestrial"],
  ])("labels a %s circle-%i spell", async (tradition, circle, tKey, cKey) => {
    await postCastChatCard(makeActor(), makeSpell({ system: { tradition, circle } }), {});
    const ctx = render().mock.calls[0][1];
    expect(ctx).toMatchObject({ traditionLabel: tKey, circleLabel: cKey, motesSpent: 0, wpSpent: 0,
      motePoolLabel: "EX2E.MotesPeripheralShort" });
    expect(render().mock.calls[0][0]).toBe("systems/exalted2e/templates/chat/spell-cast.hbs");
  });

  it("defaults a spell with no tradition/circle to Terrestrial sorcery", async () => {
    await postCastChatCard(makeActor(), { id: "x", name: "Bare", system: {} }, {});
    expect(ChatMessage.create.mock.calls[0][0].flags.exalted2e.spellCast).toMatchObject({ tradition: "sorcery", circle: 1 });
  });

  describe("ephemeral UI", () => {
    const emit = vi.fn(async () => {});
    afterEach(() => { delete game.exalted2e; });
    const ledger = { motesFromPrimary: 4, motesFromSecondary: 1, wpCommitted: 1 };

    it("on: emits a spell-cast event with a spell undo and posts no chat message", async () => {
      emit.mockClear();
      game.exalted2e = { live: { isEnabled: () => true, emit, audienceAll: () => ["gm"] } };
      await postCastChatCard(makeActor(), makeSpell(), ledger);
      expect(ChatMessage.create).not.toHaveBeenCalled();
      expect(emit).toHaveBeenCalledTimes(1);
      const f = emit.mock.calls[0][0];
      expect(f.type).toBe("sorcery.spellCast");
      expect(f.payload.undo).toMatchObject({ kind: "spell", record: { actorId: "a1", spellId: "sp1", motesFromPrimary: 4, motesFromSecondary: 1, wpCommitted: 1 } });
    });

    it("off: still posts the card with the spellCast flag", async () => {
      game.exalted2e = { live: { isEnabled: () => false, emit } };
      await postCastChatCard(makeActor(), makeSpell(), ledger);
      expect(ChatMessage.create).toHaveBeenCalledTimes(1);
      expect(ChatMessage.create.mock.calls[0][0].flags.exalted2e.spellCast).toMatchObject({ reversed: false, motesFromPrimary: 4 });
    });
  });
});

describe("interruptShaping", () => {
  it("does nothing without a shaping action, or for a non-sorcery action", async () => {
    const c = makeCombatant({ action: undefined });
    await interruptShaping(c);
    await interruptShaping(makeCombatant({ action: { actionKey: "aim" } }));
    expect(postNotice).not.toHaveBeenCalled();
    expect(c.unsetFlag).not.toHaveBeenCalled();
  });

  it("refunds both mote pools, restores WP up to max, removes the DV AE, resets initiative and posts a notice", async () => {
    const ae = { delete: vi.fn().mockResolvedValue() };
    const actor = makeActor({ system: { willpower: { value: 5, max: 6 } }, effects: { get: id => (id === "dv1" ? ae : undefined) } });
    const action = sorceryAction({ motesFromPrimary: 4, motesFromSecondary: 2, primaryPool: "peripheral",
      secondaryPool: "personal", wpCommitted: 3, dvEffectId: "dv1" });
    const c = makeCombatant({ actor, action, tick: 9 });
    await interruptShaping(c);
    expect(actor.recoverMotes).toHaveBeenNthCalledWith(1, 4, "peripheral");
    expect(actor.recoverMotes).toHaveBeenNthCalledWith(2, 2, "personal");
    expect(actor.update).toHaveBeenCalledWith({ "system.willpower.value": 6 });
    expect(ae.delete).toHaveBeenCalledTimes(1);
    expect(c.unsetFlag).toHaveBeenCalledWith("exalted2e", "multiTickAction");
    expect(c.unsetFlag).toHaveBeenCalledWith("exalted2e", "pendingAction");
    expect(c.update).toHaveBeenCalledWith({ initiative: 9 });
    expect(postNotice).toHaveBeenCalledWith("shapingInterrupted", { name: "", spell: "Fire Dart" },
      { actor, style: 0 });
  });

  it("names the interrupter when one is given", async () => {
    const c = makeCombatant({ action: sorceryAction() });
    await interruptShaping(c, "Rival");
    expect(postNotice).toHaveBeenCalledWith("shapingInterruptedBy", { name: "Rival", spell: "Fire Dart" }, expect.any(Object));
  });

  it("refunds only the pool that received motes", async () => {
    const actor = makeActor();
    const c = makeCombatant({ actor, action: sorceryAction({ motesFromPrimary: 0, motesFromSecondary: 5, secondaryPool: "personal" }) });
    await interruptShaping(c);
    expect(actor.recoverMotes).toHaveBeenCalledTimes(1);
    expect(actor.recoverMotes).toHaveBeenCalledWith(5, "personal");
  });

  it("refunds pre-ledger (legacy) state to its single motePool", async () => {
    const actor = makeActor();
    const c = makeCombatant({ actor, action: sorceryAction({ motesCommitted: 7, motePool: "personal" }) });
    await interruptShaping(c);
    expect(actor.recoverMotes).toHaveBeenCalledWith(7, "personal");
  });

  it("legacy state defaults to the peripheral pool and refunds nothing for 0 motes", async () => {
    const a1 = makeActor();
    await interruptShaping(makeCombatant({ actor: a1, action: sorceryAction({ motesCommitted: 2 }) }));
    expect(a1.recoverMotes).toHaveBeenCalledWith(2, "peripheral");
    const a2 = makeActor();
    await interruptShaping(makeCombatant({ actor: a2, action: sorceryAction({}) }));
    expect(a2.recoverMotes).not.toHaveBeenCalled();
    expect(a2.update).not.toHaveBeenCalled();
  });

  it("skips the mote refund when the actor cannot recover motes, but still refunds WP", async () => {
    const actor = makeActor({ recoverMotes: undefined });
    const c = makeCombatant({ actor, action: sorceryAction({ motesFromPrimary: 3, wpCommitted: 1 }) });
    await interruptShaping(c);
    expect(actor.update).toHaveBeenCalledWith({ "system.willpower.value": 4 });
  });

  it("does not refund WP when none was committed", async () => {
    const actor = makeActor();
    await interruptShaping(makeCombatant({ actor, action: sorceryAction({ motesFromPrimary: 1 }) }));
    expect(actor.update).not.toHaveBeenCalled();
  });

  it("tolerates a missing DV AE (already deleted) and a missing dvEffectId", async () => {
    const actor = makeActor();
    await expect(interruptShaping(makeCombatant({ actor, action: sorceryAction({ dvEffectId: "gone" }) }))).resolves.toBeUndefined();
    await expect(interruptShaping(makeCombatant({ actor, action: sorceryAction({}) }))).resolves.toBeUndefined();
  });

  it("skips actor writes when the actor no longer exists, but still clears flags", async () => {
    liveActors.clear();
    const actor = makeActor();
    const c = makeCombatant({ actor, action: sorceryAction({ motesFromPrimary: 3, wpCommitted: 2, dvEffectId: "dv1" }) });
    await interruptShaping(c);
    expect(actor.recoverMotes).not.toHaveBeenCalled();
    expect(actor.update).not.toHaveBeenCalled();
    expect(actor.effects.get).not.toHaveBeenCalled();
    expect(c.unsetFlag).toHaveBeenCalled();
  });

  it("accepts an explicit action and resets initiative to 0 when the combat has no tick", async () => {
    const c = makeCombatant({ action: undefined });
    c.parent = {};
    await interruptShaping(c, null, sorceryAction());
    expect(c.update).toHaveBeenCalledWith({ initiative: 0 });
  });

  it("a combatant with no actor is not refunded (and is treated as not live)", async () => {
    const c = makeCombatant({ actor: null, action: sorceryAction({ motesFromPrimary: 3 }) });
    await expect(interruptShaping(c)).resolves.toBeUndefined();
    expect(postNotice).toHaveBeenCalled();
  });

  it("a legacy-less combatant with no flags object is a no-op", async () => {
    await expect(interruptShaping({ actor: makeActor() })).resolves.toBeUndefined();
  });
});

describe("emitInterruptShaping", () => {
  it("interrupts directly when the user is a GM", async () => {
    game.user = { isGM: true };
    const c = makeCombatant({ action: sorceryAction() });
    await emitInterruptShaping(c, "Rival");
    expect(postNotice).toHaveBeenCalledWith("shapingInterruptedBy", expect.any(Object), expect.any(Object));
    expect(game.socket.emit).not.toHaveBeenCalled();
  });

  it("interrupts directly when the user owns the combatant's actor", async () => {
    const actor = makeActor({ testUserPermission: vi.fn().mockReturnValue(true) });
    await emitInterruptShaping(makeCombatant({ actor, action: sorceryAction() }), null);
    expect(actor.testUserPermission).toHaveBeenCalledWith(game.user, "OWNER");
    expect(postNotice).toHaveBeenCalled();
  });

  it("warns and returns false when no GM is online", async () => {
    game.users = [{ id: "g1", isGM: true, active: false }, { id: "p1", isGM: false, active: true }];
    const r = await emitInterruptShaping(makeCombatant({ action: sorceryAction() }), "Rival");
    expect(r).toBe(false);
    expect(ui.notifications.warn).toHaveBeenCalledWith("EX2E.CountermagicNoGMOnline");
    expect(game.socket.emit).not.toHaveBeenCalled();
  });

  it("routes through the socket to an active GM otherwise", async () => {
    game.users = [{ id: "p1", isGM: false, active: true }, { id: "g1", isGM: true, active: true }];
    const r = await emitInterruptShaping(makeCombatant({ action: sorceryAction() }), "Rival");
    expect(r).toBe(true);
    expect(game.socket.emit).toHaveBeenCalledWith("system.exalted2e", {
      action: "interruptShaping", combatantId: "c1", interrupterName: "Rival", targetGmId: "g1",
    });
    expect(postNotice).not.toHaveBeenCalled();
  });

  it("treats a combatant with no actor as not owned", async () => {
    game.users = [];
    const r = await emitInterruptShaping({ id: "c9", actor: null }, "Rival");
    expect(r).toBe(false);
  });
});

describe("_createSpellEffectAe", () => {
  it("warns and does nothing without an actor or spell", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await _createSpellEffectAe(null, makeSpell());
    await _createSpellEffectAe(makeActor(), null);
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it("leaves no AE for an instant spell without embedded effects", async () => {
    const actor = makeActor();
    await _createSpellEffectAe(actor, makeSpell());
    expect(actor.createEmbeddedDocuments).not.toHaveBeenCalled();
  });

  it("stamps a countermagic spellEffect AE on the caster for a lasting spell", async () => {
    const actor = makeActor();
    await _createSpellEffectAe(actor, makeSpell({ system: { duration: "scene", countermagicImmune: true, circle: 2, tradition: "necromancy" } }));
    const [type, [ae]] = actor.createEmbeddedDocuments.mock.calls[0];
    expect(type).toBe("ActiveEffect");
    expect(ae).toMatchObject({ name: "Fire Dart", icon: "dart.png", origin: "Item.sp1", transfer: false, disabled: false });
    expect(ae.flags.exalted2e.spellEffect).toEqual({
      tradition: "necromancy", circle: 2, spellId: "sp1", spellName: "Fire Dart", countermagicImmune: true,
    });
  });

  it("uses the default icon when the spell has no image, and defaults the flags", async () => {
    const actor = makeActor();
    await _createSpellEffectAe(actor, { id: "s", name: "Bare", uuid: "u", system: { duration: "day" }, effects: { size: 0, contents: [] } });
    const [, [ae]] = actor.createEmbeddedDocuments.mock.calls[0];
    expect(ae.icon).toBe("icons/svg/aura.svg");
    expect(ae.flags.exalted2e.spellEffect).toMatchObject({ tradition: "sorcery", circle: 1, countermagicImmune: false });
  });

  describe("embedded effects copied to the target", () => {
    const embedded = (extra = {}) => ({
      size: 2,
      contents: [
        { name: "Burning", icon: "burn.png", changes: [{ key: "k", value: "1" }], flags: { exalted2e: { foo: 1 } } },
        { name: "Plain", ...extra },
      ],
    });

    it("applies them to the user's current target and notifies", async () => {
      const target = makeActor({ name: "Goblin" });
      game.user = { isGM: false, targets: { first: () => ({ actor: target }) } };
      const caster = makeActor();
      await _createSpellEffectAe(caster, makeSpell({ top: { effects: embedded() } }));
      const [, aeData] = target.createEmbeddedDocuments.mock.calls[0];
      expect(aeData[0]).toMatchObject({ name: "Burning", icon: "burn.png", origin: "Item.sp1", transfer: false });
      expect(aeData[0].flags.exalted2e).toMatchObject({ foo: 1 });
      expect(aeData[0].flags.exalted2e.spellEffect.spellId).toBe("sp1");
      expect(aeData[1]).toMatchObject({ name: "Plain", icon: "icons/svg/aura.svg", changes: [] });
      expect(aeData[1].flags.exalted2e.spellEffect.spellName).toBe("Fire Dart");
      expect(ui.notifications.info).toHaveBeenCalledWith(expect.stringContaining("Goblin"));
      expect(pickTargetActor).not.toHaveBeenCalled();
    });

    it("asks the user to pick a target when none is selected", async () => {
      const target = makeActor({ name: "Ogre" });
      pickTargetActor.mockResolvedValue(target);
      await _createSpellEffectAe(makeActor(), makeSpell({ top: { effects: embedded() } }));
      expect(pickTargetActor).toHaveBeenCalledTimes(1);
      expect(target.createEmbeddedDocuments).toHaveBeenCalled();
    });

    it("applies nothing when the target pick is cancelled", async () => {
      pickTargetActor.mockResolvedValue(null);
      await _createSpellEffectAe(makeActor(), makeSpell({ top: { effects: embedded() } }));
      expect(ui.notifications.info).not.toHaveBeenCalled();
    });
  });

  it("launches the ghost-summoning flow for that subtype, even for an instant spell", async () => {
    const actor = makeActor(), spell = makeSpell({ system: { spellSubtype: "ghost-summoning" } });
    await _createSpellEffectAe(actor, spell);
    expect(ghostSummonFlow).toHaveBeenCalledWith(actor, spell);
    expect(demonSummonFlow).not.toHaveBeenCalled();
  });

  it("launches the demon-summoning flow for that subtype", async () => {
    const actor = makeActor(), spell = makeSpell({ system: { spellSubtype: "demon-summoning" } });
    await _createSpellEffectAe(actor, spell);
    expect(demonSummonFlow).toHaveBeenCalledWith(actor, spell);
    expect(ghostSummonFlow).not.toHaveBeenCalled();
  });
});
