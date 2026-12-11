// tests/live/area-builders.test.mjs
// Pure event builders for the ephemeral area attack.
import { describe, it, expect } from "vitest";
import {
  AREA_STEP, areaAttackFields, areaResistPromptFields, areaResultFields, areaApplyPromptFields,
  areaDamageFields, areaTemplatePromptFields, areaNoticeFields,
} from "../../module/live/area-builders.mjs";

const t = (key, data) => (data ? `${key}|${JSON.stringify(data)}` : key);
const ctx = { flowId: "f1", audience: ["u1"], t };

describe("AREA_STEP", () => {
  it("has the three step keys", () => {
    expect(AREA_STEP).toEqual({ RESIST: "area.resist", APPLY: "area.apply", TEMPLATE: "area.template" });
  });
});

describe("areaAttackFields", () => {
  it("is a toast with the attack name, raw damage, shape and target count", () => {
    const f = areaAttackFields({ attackerName: "Ana", weaponName: "Fire Burst", rawDamage: 7, shape: "circle", targetCount: 3, typeLabel: "Lethal" }, ctx);
    expect(f).toMatchObject({ flowId: "f1", family: "attack", type: "area.attack", audience: ["u1"] });
    expect(f.prompt).toBeUndefined();
    expect(f.display.title).toContain("Fire Burst");
    expect(f.display.lines.join("|")).toContain('"damage":7');
    expect(f.display.lines.join("|")).toContain('"shape":"circle"');
    expect(f.display.lines.join("|")).toContain('"count":3');
    expect(f.payload.rawDamage).toBe(7);
  });
});

describe("areaResistPromptFields", () => {
  const d = {
    target: { id: "t1", name: "Bob" }, attackerName: "Ana", weaponName: "Fire Burst",
    areaResist: { pool: "stamina+resistance", difficulty: 2, effect: "reduce" },
  };
  it("asks one target with a roll choice and the pool, difficulty and effect", () => {
    const f = areaResistPromptFields(d, ctx);
    expect(f).toMatchObject({ flowId: "f1", family: "attack", type: "area.resist", audience: ["u1"] });
    expect(f.prompt.step).toBe("area.resist");
    expect(f.prompt.choices.map(c => c.id)).toEqual(["roll"]);
    expect(f.prompt.header).toContain("Bob");
    const text = f.display.lines.join("|");
    expect(text).toContain("stamina+resistance");
    expect(text).toContain('"difficulty":2');
    expect(f.payload.stepInput).toEqual({ targetId: "t1", areaResist: d.areaResist });
  });
  it("names the effect in a line", () => {
    const avoid = areaResistPromptFields({ ...d, areaResist: { ...d.areaResist, effect: "avoid" } }, ctx);
    expect(avoid.display.lines.join("|")).toContain("EX2E.AreaResistEffectAvoid");
    expect(areaResistPromptFields(d, ctx).display.lines.join("|")).toContain("EX2E.AreaResistEffectReduce");
  });
});

describe("areaResultFields", () => {
  const results = [
    { id: "a", name: "Bob", passed: true, successes: 3 },
    { id: "b", name: "Cy", passed: false, successes: 0 },
    { id: "c", name: "Di", passed: false, successes: 0, noAnswer: true },
  ];
  it("has one line per target", () => {
    const f = areaResultFields({ results }, ctx);
    expect(f).toMatchObject({ family: "attack", type: "area.result", audience: ["u1"] });
    expect(f.display.lines).toHaveLength(3);
    expect(f.display.lines[0]).toContain("EX2E.LiveAreaLinePassed");
    expect(f.display.lines[0]).toContain("Bob");
    expect(f.display.lines[1]).toContain("EX2E.LiveAreaLineFailed");
    expect(f.display.lines[2]).toContain("EX2E.LiveAreaLineNoAnswer");
    expect(f.payload.results).toEqual([
      { id: "a", passed: true, successes: 3 }, { id: "b", passed: false, successes: 0 }, { id: "c", passed: false, successes: 0 },
    ]);
  });
});

describe("areaApplyPromptFields", () => {
  it("shows the final damage for this target with apply and skip", () => {
    const f = areaApplyPromptFields({ target: { id: "t1", name: "Bob" }, damage: 4, damageType: "lethal", typeLabel: "Lethal" }, ctx);
    expect(f).toMatchObject({ type: "area.apply", family: "attack" });
    expect(f.prompt.step).toBe("area.apply");
    expect(f.prompt.choices.map(c => c.id)).toEqual(["apply", "skip"]);
    expect(f.prompt.header).toContain("Bob");
    expect(f.prompt.header).toContain('"damage":4');
    expect(f.payload.stepInput).toEqual({ targetId: "t1", damage: 4, damageType: "lethal" });
  });
});

describe("areaDamageFields", () => {
  it("is a toast with a damage undo", () => {
    const before = { levels: { zero: 1 } };
    const f = areaDamageFields({ targetId: "t1", targetName: "Bob", damage: 4, typeLabel: "Lethal", before }, ctx);
    expect(f).toMatchObject({ family: "attack", type: "area.damage", audience: ["u1"] });
    expect(f.prompt).toBeUndefined();
    expect(f.display.title).toContain("Bob");
    expect(f.payload.undo).toEqual({ kind: "damage", targetId: "t1", targetName: "Bob", before });
  });
  it("has no undo without a health snapshot", () => {
    expect(areaDamageFields({ targetId: "t1", targetName: "Bob", damage: 4, typeLabel: "Lethal" }, ctx).payload.undo).toBeUndefined();
  });
});

describe("areaTemplatePromptFields", () => {
  it("offers remove and keep", () => {
    const f = areaTemplatePromptFields({ regionId: "r1", attackerName: "Ana", weaponName: "Fire Burst" }, ctx);
    expect(f).toMatchObject({ type: "area.template", family: "attack" });
    expect(f.prompt.step).toBe("area.template");
    expect(f.prompt.choices.map(c => c.id)).toEqual(["remove", "keep"]);
    expect(f.payload.stepInput).toEqual({ regionId: "r1" });
  });
});

describe("areaNoticeFields", () => {
  it("is a plain toast", () => {
    const f = areaNoticeFields("EX2E.LiveStepTimedOut", null, ctx);
    expect(f).toMatchObject({ type: "area.notice", family: "attack", audience: ["u1"] });
    expect(f.display.title).toBe("EX2E.LiveStepTimedOut");
    expect(areaNoticeFields("K", { a: 1 }, ctx).display.title).toBe('K|{"a":1}');
  });
});
