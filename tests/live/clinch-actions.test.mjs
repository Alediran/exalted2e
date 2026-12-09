// tests/live/clinch-actions.test.mjs
// Ephemeral output of the clinch sub-actions: builder, and applyClinchSubAction card vs ephemeral.
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { clinchActionFields } from "../../module/live/builders.mjs";
import { setAttackEphemeralReady } from "../../module/live/attack-support.mjs";

vi.mock("../../module/rolls/exalted-roll.mjs", () => ({ ExaltedRoll: { rollPool: vi.fn() } }));
const { applyClinchSubAction } = await import("../../module/rolls/clinch.mjs");

const t = (key, data) => (data ? `${key}|${JSON.stringify(data)}` : key);
const AUD = ["gm", "p1"];
const view = (subAction, extra = {}) => ({ subAction, controllerName: "Hero", heldName: "Foe", ...extra });

describe("clinchActionFields", () => {
  it("is an attack-family toast naming the sub-action", () => {
    const f = clinchActionFields(view("hold"), { audience: AUD, t });
    expect(f).toMatchObject({ family: "attack", type: "attack.clinchAction", audience: AUD });
    expect(f.prompt).toBeUndefined();
    expect(f.display.title).toBe('EX2E.LiveClinchHold|{"controller":"Hero","held":"Foe"}');
    expect(f.display.lines).toEqual([]);
    expect(f.payload).toEqual({ subAction: "hold", controller: "Hero", held: "Foe" });
  });
  it("crush shows the damage", () => {
    const f = clinchActionFields(view("crush", { damage: 4 }), { audience: AUD, t });
    expect(f.display.title).toContain("EX2E.LiveClinchCrush");
    expect(f.display.lines).toEqual(['EX2E.LiveClinchDamage|{"damage":4}']);
    expect(f.payload.damage).toBe(4);
  });
  it("throw shows damage, prone and the end of the clinch", () => {
    const f = clinchActionFields(view("throw", { damage: 4, prone: true }), { audience: AUD, t });
    expect(f.display.title).toContain("EX2E.LiveClinchThrow");
    expect(f.display.lines).toEqual(['EX2E.LiveClinchDamage|{"damage":4}', 'EX2E.LiveClinchProne|{"held":"Foe"}', "EX2E.ClinchEnded"]);
  });
  it("release shows the end of the clinch", () => {
    const f = clinchActionFields(view("release"), { audience: AUD, t });
    expect(f.display.title).toContain("EX2E.LiveClinchRelease");
    expect(f.display.lines).toEqual(["EX2E.ClinchEnded"]);
  });
  it("uses a different icon for each sub-action and passes a flow id through", () => {
    const icons = ["hold", "crush", "throw", "release"].map(s => clinchActionFields(view(s), { audience: AUD, t }).display.icon);
    expect(new Set(icons).size).toBe(4);
    expect(clinchActionFields(view("hold"), { flowId: "f1", audience: AUD, t }).flowId).toBe("f1");
  });
});

describe("applyClinchSubAction output path", () => {
  const origUser = game.user, origCombats = game.combats, origActors = game.actors;
  const emit = vi.fn(async () => {});
  const live = { isEnabled: () => true, emit, audienceForActors: () => ["gm"] };
  const actor = (name, extra = {}) => ({
    id: name.toLowerCase(), name, system: { attributes: { strength: { value: 3 } } },
    applyDamage: vi.fn().mockResolvedValue(), toggleStatusEffect: vi.fn().mockResolvedValue(), ...extra,
  });
  const make = () => {
    const held = { id: "h", actor: actor("Foe"), initiative: 10, flags: { exalted2e: {} },
      update: vi.fn().mockResolvedValue(), setFlag: vi.fn().mockResolvedValue(), unsetFlag: vi.fn().mockResolvedValue(),
      parent: { id: "c1" }, collection: { has: () => true } };
    const ctrl = { id: "c", actor: actor("Hero"), initiative: 12, flags: { exalted2e: { clinch: { role: "controller", heldCombatantId: "h" } } },
      update: vi.fn().mockResolvedValue(), setFlag: vi.fn().mockResolvedValue(), unsetFlag: vi.fn().mockResolvedValue(),
      parent: { id: "c1" }, collection: { has: () => true } };
    return { ctrl, held, combat: { combatants: { get: id => (id === "h" ? held : ctrl) } } };
  };

  beforeEach(() => {
    vi.clearAllMocks();
    game.user = { id: "me", isGM: false };
    game.combats = { has: () => true };
    game.actors = { has: () => true };
    game.exalted2e = { live };
    live.isEnabled = () => true;
    setAttackEphemeralReady(true);
  });
  afterEach(() => { game.user = origUser; game.combats = origCombats; game.actors = origActors; delete game.exalted2e; setAttackEphemeralReady(true); });

  it("posts the chat card when the live engine is off", async () => {
    live.isEnabled = () => false;
    const { ctrl, combat } = make();
    await applyClinchSubAction(combat, ctrl, "hold");
    expect(ChatMessage.create).toHaveBeenCalledTimes(1);
    expect(emit).not.toHaveBeenCalled();
  });

  it("posts the chat card when the attack-ready switch is off", async () => {
    setAttackEphemeralReady(false);
    const { ctrl, combat } = make();
    await applyClinchSubAction(combat, ctrl, "release");
    expect(ChatMessage.create).toHaveBeenCalledTimes(1);
    expect(emit).not.toHaveBeenCalled();
  });

  for (const sub of ["hold", "crush", "throw", "release"]) {
    it(`emits a log entry and posts no card for ${sub} when ephemeral`, async () => {
      const { ctrl, held, combat } = make();
      await applyClinchSubAction(combat, ctrl, sub);
      expect(ChatMessage.create).not.toHaveBeenCalled();
      expect(emit).toHaveBeenCalledOnce();
      const f = emit.mock.calls[0][0];
      expect(f).toMatchObject({ family: "attack", type: "attack.clinchAction", payload: { subAction: sub, controller: "Hero", held: "Foe" } });
      expect(f.audience).toEqual(expect.arrayContaining(["gm", "me"]));
      expect(ctrl.setFlag).toHaveBeenCalledWith("exalted2e", "pendingAction", expect.objectContaining({ actionKey: expect.stringContaining("clinch") }));
      if (sub === "crush") expect(held.actor.applyDamage).toHaveBeenCalledWith(expect.any(Number), "bashing", { unsoakable: true });
    });
  }

  it("falls back to the card when the emit fails", async () => {
    emit.mockRejectedValueOnce(new Error("boom"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { ctrl, combat } = make();
    await applyClinchSubAction(combat, ctrl, "hold");
    expect(ChatMessage.create).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});
