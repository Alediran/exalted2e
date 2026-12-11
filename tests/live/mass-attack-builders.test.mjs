// tests/live/mass-attack-builders.test.mjs
// Phase 15 C2: the mass combat attack result toast (same data as templates/chat/mass-combat-result.hbs).
import { describe, it, expect } from "vitest";
import { massAttackResultFields } from "../../module/live/builders.mjs";

const t = (key, data) => (data ? `${key}|${JSON.stringify(data)}` : key);
const AUD = ["u1", "gm"];

const base = {
  attackerName: "Legion", defenderName: "Rebels", heroAttacker: false, heroDefender: false, ranged: false,
  attackPool: 8, attackSuccesses: 4, effectiveSuccesses: 7, defenderDrill: 2, defenderDV: 0,
  hit: true, netDamage: 3,
  healthBefore: 10, healthAfter: 7, magBefore: 6, magAfterRout: 4, magLostToDamage: 2,
  routDiff: 2, routSuccesses: 1, routHolds: false, routMagLoss: 1,
  defChokepoint: false, defChokepointLabel: "",
};
const fields = (d = {}) => massAttackResultFields({ ...base, ...d }, { audience: AUD, t });

describe("massAttackResultFields", () => {
  it("is an attack toast of type mass.attack with the attacker and defender in the title and no undo", () => {
    const f = fields();
    expect(f).toMatchObject({ family: "attack", type: "mass.attack", audience: AUD });
    expect(f.display.title).toBe("Legion → Rebels");
    expect(f.payload.undo).toBeUndefined();
    expect(f.payload).toMatchObject({ hit: true, netDamage: 3 });
  });

  it("a unit hit lists the roll, the hit, the net damage, health and magnitude before and after, and the rout", () => {
    const lines = fields().display.lines;
    expect(lines[0]).toBe("EX2E.MassCombatAttack");
    expect(lines).toContain('EX2E.LiveMassAttackRoll|{"pool":8,"successes":4,"effective":7,"against":"EX2E.Drill 2"}');
    expect(lines).toContain("EX2E.MassCombatHit");
    expect(lines).toContain('EX2E.LiveMassAttackNetDamage|{"damage":3}');
    expect(lines).toContain('EX2E.LiveMassAttackHealth|{"before":10,"after":7}');
    expect(lines).toContain('EX2E.LiveMassAttackMagnitude|{"before":6,"after":4}');
    expect(lines).toContain('EX2E.LiveMassAttackRouted|{"name":"Rebels","successes":1,"difficulty":2}');
  });

  it("a rout check that holds says so", () => {
    const lines = fields({ routHolds: true, routSuccesses: 3, magAfterRout: 5 }).display.lines;
    expect(lines).toContain('EX2E.LiveMassAttackRoutHolds|{"successes":3,"difficulty":2}');
    expect(lines.some(l => l.startsWith("EX2E.LiveMassAttackRouted"))).toBe(false);
  });

  it("no magnitude lost: no rout line", () => {
    const lines = fields({ magLostToDamage: 0, magAfterRout: 6, healthAfter: 9 }).display.lines;
    expect(lines.some(l => l.startsWith("EX2E.LiveMassAttackRout"))).toBe(false);
  });

  it("a miss shows the roll and the miss, and nothing about damage", () => {
    const f = fields({ hit: false, netDamage: 0 });
    expect(f.display.lines).toContain("EX2E.MassCombatMiss");
    expect(f.display.lines.some(l => /NetDamage|Health|Magnitude|Rout/.test(l))).toBe(false);
    expect(f.payload).toMatchObject({ hit: false, netDamage: 0 });
  });

  it("a chokepoint adds its warning line (the label the roll already built)", () => {
    const lines = fields({ defChokepoint: true, defChokepointLabel: "Chokepoint: 2 attackers" }).display.lines;
    expect(lines).toContain("Chokepoint: 2 attackers");
  });

  it("hero attacker: labelled, rolled against the unit's DV, health and magnitude still shown", () => {
    const f = fields({ heroAttacker: true, attackerName: "Hero", ranged: true, defenderDV: 4 });
    expect(f.display.lines[0]).toBe("EX2E.HeroAttacksUnit");
    expect(f.display.lines).toContain('EX2E.LiveMassAttackRoll|{"pool":8,"successes":4,"effective":7,"against":"EX2E.UnitDodgeDV 4"}');
    expect(f.display.lines).toContain('EX2E.LiveMassAttackHealth|{"before":10,"after":7}');
  });

  it("hero defender (unit attacks hero): rolled against DV, no health or magnitude or rout lines, net damage shown", () => {
    const f = fields({ heroDefender: true, defenderDV: 5 });
    expect(f.display.lines[0]).toBe("EX2E.UnitAttacksHero");
    expect(f.display.lines).toContain('EX2E.LiveMassAttackRoll|{"pool":8,"successes":4,"effective":7,"against":"EX2E.DV 5"}');
    expect(f.display.lines).toContain('EX2E.LiveMassAttackNetDamage|{"damage":3}');
    expect(f.display.lines.some(l => /Health|Magnitude|Rout/.test(l))).toBe(false);
  });
});
