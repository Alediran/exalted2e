// tests/live/npc-attack-builders.test.mjs
import { describe, it, expect } from "vitest";
import { npcAttackResultFields, oathBotchFields } from "../../module/live/builders.mjs";

const t = (key, data) => (data ? key + JSON.stringify(data) : key);
const AUD = ["u1", "gm"];
const ctx = { audience: AUD, t };

const base = {
  actorName: "Ogre", attackName: "Claw", targetName: "Ana", targetId: "t1",
  pool: 8, woundPenalty: 0, successes: 5, targetDV: 3, hit: true, hardnessStops: false,
  rawPool: 5, dmgType: "L", targetHardness: 0, targetSoak: 2, finalDamage: 3,
};

describe("npcAttackResultFields", () => {
  it("builds a hit with damage and carries no undo (the roll does not apply damage)", () => {
    const f = npcAttackResultFields(base, ctx);
    expect(f).toEqual({
      family: "attack", type: "npc.attack", audience: AUD,
      display: {
        title: "Claw",
        lines: [
          'EX2E.LiveNpcAttackWho{"actor":"Ogre","target":"Ana"}',
          'EX2E.LiveNpcAttackRoll{"pool":8,"successes":5}',
          'EX2E.LiveNpcAttackDV{"dv":3}',
          'EX2E.NpcAttackDamage{"raw":5,"type":"L","soak":2,"final":3}',
        ],
        icon: "fa-solid fa-khanda",
      },
      payload: { hit: true, finalDamage: 3 },
    });
    expect(f.payload.undo).toBeUndefined();
  });

  it("builds a miss", () => {
    const f = npcAttackResultFields({ ...base, hit: false, successes: 1, finalDamage: 0 }, ctx);
    expect(f.display.lines.at(-1)).toBe("EX2E.Miss");
    expect(f.payload).toEqual({ hit: false, finalDamage: 0 });
  });

  it("builds a hit stopped by hardness", () => {
    const f = npcAttackResultFields({ ...base, hardnessStops: true, targetHardness: 5, finalDamage: 0 }, ctx);
    expect(f.display.lines.at(-1)).toBe('EX2E.NpcAttackStopped{"raw":5,"type":"L","hardness":5}');
    expect(f.payload).toEqual({ hit: true, finalDamage: 0 });
  });

  it("builds a hit with 0 final damage", () => {
    const f = npcAttackResultFields({ ...base, targetSoak: 9, finalDamage: 0 }, ctx);
    expect(f.display.lines.at(-1)).toBe('EX2E.NpcAttackDamage{"raw":5,"type":"L","soak":9,"final":0}');
    expect(f.payload.finalDamage).toBe(0);
  });

  it("shows the wound penalty in the pool line", () => {
    const f = npcAttackResultFields({ ...base, woundPenalty: 2, pool: 6 }, ctx);
    expect(f.display.lines[1]).toBe('EX2E.LiveNpcAttackRollWound{"pool":6,"penalty":2,"successes":5}');
  });
});

describe("oathBotchFields", () => {
  it("builds the system toast", () => {
    const f = oathBotchFields({ actorName: "Ana", descriptions: "never lie", n: 2 }, ctx);
    expect(f).toEqual({
      family: "system", type: "oath.botch", audience: AUD,
      display: {
        title: "EX2E.OathBotchCardTitle",
        lines: ["Ana", "never lie", 'EX2E.OathBotchCardBody{"n":2}'],
        icon: "fa-solid fa-scale-unbalanced",
      },
      payload: { n: 2 },
    });
  });
});
