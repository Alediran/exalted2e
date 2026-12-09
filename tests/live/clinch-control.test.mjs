// tests/live/clinch-control.test.mjs
// Ephemeral output of the clinch control roll: builder, and rollClinchControl card vs ephemeral.
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { clinchControlFields } from "../../module/live/builders.mjs";

const rollPool = vi.fn();
vi.mock("../../module/rolls/exalted-roll.mjs", () => ({ ExaltedRoll: { rollPool: (...a) => rollPool(...a) } }));
const { rollClinchControl } = await import("../../module/rolls/clinch.mjs");

const t = (key, data) => (data ? `${key}|${JSON.stringify(data)}` : key);
const AUD = ["gm", "p1"];
const won = { controllerName: "Hero", heldName: "Foe", attackerSuccesses: 5, defenderSuccesses: 2, established: true, controlMargin: 3 };
const lost = { controllerName: "Hero", heldName: "Foe", attackerSuccesses: 1, defenderSuccesses: 4, established: false, controlMargin: 0 };

describe("clinchControlFields", () => {
  it("is an attack-family toast for an established clinch with both success counts", () => {
    const f = clinchControlFields(won, { audience: AUD, t });
    expect(f).toMatchObject({ family: "attack", type: "attack.clinchControl", audience: AUD });
    expect(f.prompt).toBeUndefined();
    expect(f.display.title).toBe('EX2E.LiveClinchEstablished|{"controller":"Hero","held":"Foe","margin":3}');
    expect(f.display.lines).toEqual([
      'EX2E.LiveClinchSuccesses|{"name":"Hero","count":5}',
      'EX2E.LiveClinchSuccesses|{"name":"Foe","count":2}',
    ]);
    expect(f.payload).toEqual({ established: true, controlMargin: 3, controller: "Hero", held: "Foe" });
  });
  it("names the failure and does not show a margin", () => {
    const f = clinchControlFields(lost, { audience: AUD, t });
    expect(f.display.title).toBe('EX2E.LiveClinchFailed|{"controller":"Hero","held":"Foe"}');
    expect(f.payload.established).toBe(false);
    expect(f.display.icon).not.toBe(clinchControlFields(won, { audience: AUD, t }).display.icon);
  });
  it("passes a flow id through when given", () => {
    expect(clinchControlFields(won, { flowId: "f1", audience: AUD, t }).flowId).toBe("f1");
  });
});

describe("rollClinchControl output path", () => {
  const origUser = game.user;
  const emit = vi.fn(async () => {});
  const live = { isEnabled: () => true, emit, audienceForActors: () => ["gm"] };
  const actor = (name, id) => ({ id, name, system: { attributes: { strength: { value: 3 } }, abilities: { martialArts: { value: 2 } } } });

  beforeEach(() => {
    vi.clearAllMocks();
    rollPool.mockReset();
    rollPool.mockResolvedValueOnce({ successes: 5 }).mockResolvedValueOnce({ successes: 2 });
    game.user = { id: "me", isGM: false };
    game.exalted2e = { live };
  });
  afterEach(() => { game.user = origUser; delete game.exalted2e; });

  it("posts the chat card by default", async () => {
    const result = await rollClinchControl(actor("Hero", "h"), actor("Foe", "f"));
    expect(ChatMessage.create).toHaveBeenCalledTimes(1);
    expect(emit).not.toHaveBeenCalled();
    expect(result).toEqual({ attackerSuccesses: 5, defenderSuccesses: 2, controlMargin: 3, attackerWins: true });
  });

  it("emits a log entry and posts no card when ephemeral", async () => {
    const result = await rollClinchControl(actor("Hero", "h"), actor("Foe", "f"), { ephemeral: true });
    expect(ChatMessage.create).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledOnce();
    const f = emit.mock.calls[0][0];
    expect(f).toMatchObject({ family: "attack", type: "attack.clinchControl" });
    expect(f.audience).toEqual(expect.arrayContaining(["gm", "me"]));
    expect(f.payload).toMatchObject({ established: true, controlMargin: 3, controller: "Hero", held: "Foe" });
    expect(result.attackerWins).toBe(true);
  });

  it("emits the failure when the defender wins", async () => {
    rollPool.mockReset();
    rollPool.mockResolvedValueOnce({ successes: 1 }).mockResolvedValueOnce({ successes: 4 });
    const result = await rollClinchControl(actor("Hero", "h"), actor("Foe", "f"), { ephemeral: true });
    expect(emit.mock.calls[0][0].payload.established).toBe(false);
    expect(result).toMatchObject({ attackerWins: false, controlMargin: 0 });
  });

  it("falls back to the card when the live engine is off or the emit fails", async () => {
    live.isEnabled = () => false;
    await rollClinchControl(actor("Hero", "h"), actor("Foe", "f"), { ephemeral: true });
    expect(ChatMessage.create).toHaveBeenCalledTimes(1);
    live.isEnabled = () => true;
    rollPool.mockResolvedValueOnce({ successes: 5 }).mockResolvedValueOnce({ successes: 2 });
    emit.mockRejectedValueOnce(new Error("boom"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await rollClinchControl(actor("Hero", "h"), actor("Foe", "f"), { ephemeral: true });
    expect(ChatMessage.create).toHaveBeenCalledTimes(2);
    spy.mockRestore();
  });
});
