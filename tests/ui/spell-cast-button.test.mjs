import { describe, it, expect, afterEach } from "vitest";
import { computeSpellCastButtonState } from "../../module/ui/spell-cast-button.mjs";

function makeItem({ circle = 1, tradition, cost = {}, id = "sp1", name = "Death of Obsidian Butterflies",
                    minimumClarity, actorSys = {}, noActor = false, combatAction } = {}) {
  const actor = noActor ? null : {
    id: "a1",
    system: {
      sorcery: { initiation: 3 },
      necromancy: { initiation: 3 },
      weaving: { initiation: 2 },
      motes: { peripheral: { value: 10 }, personal: { value: 5 } },
      willpower: { value: 5 },
      ...actorSys,
    },
  };
  game.combats = combatAction === undefined ? { contents: [] } : {
    contents: [{ combatants: { contents: [{ actorId: "a1", flags: { exalted2e: { multiTickAction: combatAction } } }] } }],
  };
  return { id, name, actor, system: { circle, tradition, cost, minimumClarity } };
}

afterEach(() => { delete game.combats; });

describe("computeSpellCastButtonState", () => {
  it("is hidden when the spell has no actor (or there is no item)", () => {
    expect(computeSpellCastButtonState(makeItem({ noActor: true }))).toEqual({ visible: false });
    expect(computeSpellCastButtonState(undefined)).toEqual({ visible: false });
  });

  it("is a plain enabled Cast button by default", () => {
    expect(computeSpellCastButtonState(makeItem())).toEqual({
      visible: true, enabled: true, label: "EX2E.SpellCastButton", tooltip: "",
    });
  });

  it("works when game.combats is absent", () => {
    const item = makeItem();
    delete game.combats;
    expect(computeSpellCastButtonState(item).enabled).toBe(true);
  });

  describe("initiation gate", () => {
    it("blocks a Celestial spell for a Terrestrial sorcerer and names the circle", () => {
      const r = computeSpellCastButtonState(makeItem({ circle: 2, actorSys: { sorcery: { initiation: 1 } } }));
      expect(r).toMatchObject({ visible: true, enabled: false, label: "EX2E.SpellCastButton" });
      expect(r.tooltip).toContain("EX2E.SpellCastCantInitiation");
      expect(r.tooltip).toContain("EX2E.CircleCelestial");
    });

    it("uses the necromancy initiation and circle names for necromancy spells", () => {
      const r = computeSpellCastButtonState(makeItem({ tradition: "necromancy", circle: 3, actorSys: { necromancy: { initiation: 2 } } }));
      expect(r.enabled).toBe(false);
      expect(r.tooltip).toContain("EX2E.CircleVoid");
    });

    it("falls back to the Terrestrial circle name for an unknown circle", () => {
      const r = computeSpellCastButtonState(makeItem({ circle: 9, actorSys: { sorcery: { initiation: 0 } } }));
      expect(r.tooltip).toContain("EX2E.CircleTerrestrial");
    });

    it("treats a missing tradition block as initiation 0", () => {
      const r = computeSpellCastButtonState(makeItem({ actorSys: { sorcery: undefined } }));
      expect(r.enabled).toBe(false);
    });

    it("allows casting at exactly the required initiation", () => {
      expect(computeSpellCastButtonState(makeItem({ circle: 2, actorSys: { sorcery: { initiation: 2 } } })).enabled).toBe(true);
    });
  });

  describe("weaving clarity gate", () => {
    const clarity = (total) => ({ splat: { alchemical: { clarity: { total } } } });

    it("blocks weaving when Clarity is below the spell minimum, reporting need and have", () => {
      const r = computeSpellCastButtonState(makeItem({ tradition: "weaving", minimumClarity: 4, actorSys: clarity(2) }));
      expect(r.enabled).toBe(false);
      expect(r.tooltip).toContain("EX2E.SpellCastCantClarity");
      expect(r.tooltip).toContain('"need":4');
      expect(r.tooltip).toContain('"have":2');
    });

    it("treats missing Clarity data as 0", () => {
      const r = computeSpellCastButtonState(makeItem({ tradition: "weaving", minimumClarity: 1 }));
      expect(r.enabled).toBe(false);
      expect(r.tooltip).toContain('"have":0');
    });

    it("allows weaving once Clarity meets the minimum (or none is required)", () => {
      expect(computeSpellCastButtonState(makeItem({ tradition: "weaving", minimumClarity: 3, actorSys: clarity(3) })).enabled).toBe(true);
      expect(computeSpellCastButtonState(makeItem({ tradition: "weaving" })).enabled).toBe(true);
    });

    it("does not apply the Clarity gate to other traditions", () => {
      expect(computeSpellCastButtonState(makeItem({ minimumClarity: 9, actorSys: clarity(0) })).enabled).toBe(true);
    });
  });

  describe("multi-tick actions", () => {
    it("is disabled while busy with a non-sorcery action, using the localised action name", () => {
      const r = computeSpellCastButtonState(makeItem({ combatAction: { actionKey: "aim" } }));
      expect(r.enabled).toBe(false);
      expect(r.tooltip).toContain("EX2E.SpellCastBusyOther");
      expect(r.tooltip).toContain("EX2E.ActionAim");
    });

    it("falls back to the raw key for an unregistered action", () => {
      const r = computeSpellCastButtonState(makeItem({ combatAction: { actionKey: "mystery" } }));
      expect(r.enabled).toBe(false);
      expect(r.tooltip).toContain("mystery");
    });

    it("is disabled while shaping a different spell, naming it", () => {
      const r = computeSpellCastButtonState(makeItem({
        combatAction: { actionKey: "sorcery", state: { spellId: "other", spellName: "Emerald Countermagic" } },
      }));
      expect(r.enabled).toBe(false);
      expect(r.tooltip).toContain("EX2E.SpellCastBusyShaping");
      expect(r.tooltip).toContain("Emerald Countermagic");
    });

    it("shows an empty spell name when the other shaping state has none", () => {
      const r = computeSpellCastButtonState(makeItem({ combatAction: { actionKey: "sorcery", state: { spellId: "other" } } }));
      expect(r.tooltip).toContain('"spell":""');
    });

    it("offers Release once every shape action is complete", () => {
      const r = computeSpellCastButtonState(makeItem({
        combatAction: { actionKey: "sorcery", state: { spellId: "sp1", completedShapeActions: 3, totalShapeActions: 3 } },
      }));
      expect(r.enabled).toBe(true);
      expect(r.label).toContain("EX2E.SpellCastReleaseLabel");
      expect(r.label).toContain("Death of Obsidian Butterflies");
      expect(r.tooltip).toBe("");
    });

    it("treats missing counters as complete (0 === 0)", () => {
      const r = computeSpellCastButtonState(makeItem({ combatAction: { actionKey: "sorcery", state: { spellId: "sp1" } } }));
      expect(r.label).toContain("EX2E.SpellCastReleaseLabel");
    });

    it("offers Continue shaping with the next k of total mid-shape", () => {
      const r = computeSpellCastButtonState(makeItem({
        combatAction: { actionKey: "sorcery", state: { spellId: "sp1", completedShapeActions: 1, totalShapeActions: 3 } },
      }));
      expect(r.enabled).toBe(true);
      expect(r.label).toContain("EX2E.SpellCastShapingBtn");
      expect(r.label).toContain('"k":2');
      expect(r.label).toContain('"total":3');
    });

    it("ignores combatants belonging to other actors", () => {
      const item = makeItem();
      game.combats = { contents: [{ combatants: { contents: [{ actorId: "zzz", flags: { exalted2e: { multiTickAction: { actionKey: "aim" } } } }] } }] };
      expect(computeSpellCastButtonState(item).enabled).toBe(true);
    });

    it("tolerates a combat with no combatants collection and a combatant without flags", () => {
      const item = makeItem();
      game.combats = { contents: [{}, { combatants: { contents: [{ actorId: "a1" }] } }] };
      expect(computeSpellCastButtonState(item).enabled).toBe(true);
    });
  });

  describe("resource gates", () => {
    it("blocks when personal + peripheral motes are below the cost", () => {
      const r = computeSpellCastButtonState(makeItem({ cost: { motes: 20 } }));
      expect(r.enabled).toBe(false);
      expect(r.tooltip).toContain("EX2E.SpellCastCantMotes");
      expect(r.tooltip).toContain('"need":20');
      expect(r.tooltip).toContain('"have":15');
    });

    it("allows casting when both pools together exactly cover the cost", () => {
      expect(computeSpellCastButtonState(makeItem({ cost: { motes: 15 } })).enabled).toBe(true);
    });

    it("treats missing mote pools as 0", () => {
      const r = computeSpellCastButtonState(makeItem({ cost: { motes: 1 }, actorSys: { motes: {} } }));
      expect(r.enabled).toBe(false);
      expect(r.tooltip).toContain('"have":0');
    });

    it("blocks when Willpower is below the cost", () => {
      const r = computeSpellCastButtonState(makeItem({ cost: { willpower: 2 }, actorSys: { willpower: { value: 1 } } }));
      expect(r.enabled).toBe(false);
      expect(r.tooltip).toContain("EX2E.SpellCastCantWillpower");
      expect(r.tooltip).toContain('"need":2');
      expect(r.tooltip).toContain('"have":1');
    });

    it("treats missing Willpower as 0", () => {
      const r = computeSpellCastButtonState(makeItem({ cost: { willpower: 1 }, actorSys: { willpower: undefined } }));
      expect(r.enabled).toBe(false);
    });

    it("checks motes before Willpower", () => {
      const r = computeSpellCastButtonState(makeItem({ cost: { motes: 99, willpower: 99 } }));
      expect(r.tooltip).toContain("EX2E.SpellCastCantMotes");
    });
  });
});
