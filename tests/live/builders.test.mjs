// tests/live/builders.test.mjs
import { describe, it, expect } from "vitest";
import {
  ledgerCostParts, rollEventFields, charmActivationFields, combinedActivationFields,
} from "../../module/live/builders.mjs";

// Fake localizer: key plus data, so tests see what the builder asked for.
const t = (key, data) => (data ? `${key}|${JSON.stringify(data)}` : key);
const AUD = ["u1", "gm"];

describe("ledgerCostParts", () => {
  it("lists every spent resource in the legacy order", () => {
    const parts = ledgerCostParts({
      moteBreakdown: { fromPrimary: 3, fromSecondary: 2 },
      willpower: 1, bashing: 1, lethal: 2, aggravated: 3, xp: 4,
    });
    expect(parts).toEqual(["5m", "1wp", "1b", "2l", "3a", "4xp"]);
  });
  it("returns an empty list for a free or missing ledger", () => {
    expect(ledgerCostParts({})).toEqual([]);
    expect(ledgerCostParts(null)).toEqual([]);
    expect(ledgerCostParts({ moteBreakdown: { fromPrimary: 0, fromSecondary: 0 } })).toEqual([]);
  });
});

describe("rollEventFields", () => {
  const base = { pool: 4, dice: [10, 7, 3, 1], successes: 3, botch: false, failure: false,
    flavor: "Sneak", actorName: "Ana", stunt: 0, moteCost: 0 };

  it("builds a success toast", () => {
    const f = rollEventFields(base, { audience: AUD, t });
    expect(f.family).toBe("roll");
    expect(f.type).toBe("roll.result");
    expect(f.audience).toEqual(AUD);
    expect(f.display.title).toBe("Sneak");
    expect(f.display.lines).toEqual([
      "Ana",
      'EX2E.LiveRollSuccesses|{"count":3}',
      'EX2E.LiveRollPool|{"pool":4,"dice":"10 7 3 1"}',
    ]);
    expect(f.payload).toMatchObject({ pool: 4, successes: 3, botch: false, dice: [10, 7, 3, 1] });
  });
  it("uses the singular key for one success", () => {
    const f = rollEventFields({ ...base, successes: 1 }, { audience: AUD, t });
    expect(f.display.lines[1]).toBe('EX2E.LiveRollSuccessOne');
  });
  it("labels a botch and a failure", () => {
    expect(rollEventFields({ ...base, successes: 0, botch: true }, { audience: AUD, t }).display.lines[1]).toBe("EX2E.LiveRollBotch");
    expect(rollEventFields({ ...base, successes: 0, failure: true }, { audience: AUD, t }).display.lines[1]).toBe("EX2E.LiveRollFailure");
  });
  it("falls back to the default title and skips the actor line when there is no name", () => {
    const f = rollEventFields({ ...base, flavor: "", actorName: "" }, { audience: AUD, t });
    expect(f.display.title).toBe("EX2E.RollResultTitle");
    expect(f.display.lines[0]).toBe('EX2E.LiveRollSuccesses|{"count":3}');
  });
  it("adds stunt and mote cost lines when present", () => {
    const f = rollEventFields({ ...base, stunt: 2, moteCost: 3 }, { audience: AUD, t });
    expect(f.display.lines).toContain('EX2E.LiveRollStunt|{"value":2}');
    expect(f.display.lines).toContain('EX2E.LiveRollMoteCost|{"motes":3}');
  });
});

describe("charmActivationFields", () => {
  it("shows the charm, the actor and the cost", () => {
    const f = charmActivationFields(
      { charmId: "c1", charmName: "Prayer", actorName: "Ana", ledger: { moteBreakdown: { fromPrimary: 5, fromSecondary: 0 }, willpower: 1 } },
      { audience: AUD, t });
    expect(f.family).toBe("charm");
    expect(f.type).toBe("charm.activated");
    expect(f.display.title).toBe('EX2E.LiveCharmActivated|{"name":"Prayer"}');
    expect(f.display.lines).toEqual(["Ana", 'EX2E.LiveCharmCost|{"cost":"5m, 1wp"}']);
    const ledger = { moteBreakdown: { fromPrimary: 5, fromSecondary: 0 }, willpower: 1 };
    expect(f.payload).toEqual({ charmId: "c1", ledger, undo: { kind: "charm", record: { charmId: "c1", actorId: undefined, ledger } } });
  });
  it("says a charm with no cost is free", () => {
    const f = charmActivationFields({ charmId: "c1", charmName: "Prayer", actorName: "", ledger: {} }, { audience: AUD, t });
    expect(f.display.lines).toEqual(['EX2E.LiveCharmCost|{"cost":"EX2E.LiveCharmCostFree"}']);
  });
});

describe("combinedActivationFields", () => {
  it("lists each charm with its cost under the given title", () => {
    const entries = [
      { charmId: "a", charmName: "One", ledger: { moteBreakdown: { fromPrimary: 2, fromSecondary: 0 } } },
      { charmId: "b", charmName: "Two", ledger: {} },
    ];
    const f = combinedActivationFields(entries, { audience: AUD, t, title: "Combo", actorName: "Ana" });
    expect(f.type).toBe("charm.combined");
    expect(f.display.title).toBe("Combo");
    expect(f.display.lines).toEqual(["Ana", "One: 2m", "Two: EX2E.LiveCharmCostFree"]);
    expect(f.payload.charmIds).toEqual(["a", "b"]);
  });
});

describe("charm events carry undo data", () => {
  const ledger = { motes: { personal: 3 } };
  it("a single activation carries a charm undo record", () => {
    const f = charmActivationFields({ charmId: "c1", actorId: "a1", charmName: "X", actorName: "Ana", ledger }, { audience: ["u1"], t });
    expect(f.payload.undo).toEqual({ kind: "charm", record: { charmId: "c1", actorId: "a1", ledger } });
  });
  it("a combined activation carries every entry", () => {
    const entries = [
      { charmId: "c1", actorId: "a1", charmName: "X", ledger },
      { charmId: "c2", actorId: "a1", charmName: "Y", ledger: {} },
    ];
    const f = combinedActivationFields(entries, { audience: ["u1"], t, title: "T", actorName: "Ana", actorId: "a1" });
    expect(f.payload.undo).toEqual({
      kind: "charm",
      record: { combined: true, actorId: "a1", entries: [
        { charmId: "c1", actorId: "a1", ledger }, { charmId: "c2", actorId: "a1", ledger: {} },
      ] },
    });
  });
});

describe("ledgerCostParts: Infinite Mastery commitment", () => {
  it("adds the extra committed motes to the mote total", () => {
    const parts = ledgerCostParts({ moteBreakdown: { fromPrimary: 2, fromSecondary: 0 }, masteryCommitted: 3, willpower: 1 });
    expect(parts).toEqual(["5m", "1wp"]);
  });
  it("shows the commitment even with no base breakdown", () => {
    expect(ledgerCostParts({ masteryCommitted: 4 })).toEqual(["4m"]);
  });
});
