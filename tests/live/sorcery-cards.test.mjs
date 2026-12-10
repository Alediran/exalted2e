// tests/live/sorcery-cards.test.mjs
// Ephemeral output of the sorcery cards and the Greater Sign card (Phase 10, Batch D).
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  undoActorId, spellCastSpec, spellAttackSpec, thaumaturgySpec, greaterSignSpec,
} from "../../module/live/sorcery-cards.mjs";
import { declarationFields } from "../../module/live/declarations.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = rel => fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");

const t = (k, d) => (d ? `${k}|${JSON.stringify(d)}` : k);
const AUD = ["gm", "p1"];

describe("undoActorId", () => {
  it("reads the target for damage and the record actor for the other kinds", () => {
    expect(undoActorId({ kind: "damage", targetId: "t1" })).toBe("t1");
    expect(undoActorId({ kind: "charm", record: { actorId: "a1" } })).toBe("a1");
    expect(undoActorId({ kind: "spell", record: { actorId: "a2" } })).toBe("a2");
    expect(undoActorId({ kind: "sign", record: { actorId: "a3", itemId: "i" } })).toBe("a3");
  });
  it("is null for nothing", () => {
    expect(undoActorId(null)).toBeNull();
    expect(undoActorId({ kind: "spell" })).toBeNull();
  });
});

describe("spellCastSpec", () => {
  const record = { actorId: "a1", spellId: "s1", spellName: "Fire Dart", motesFromPrimary: 5, motesFromSecondary: 0,
    primaryPool: "peripheral", secondaryPool: "personal", wpCommitted: 1, reversed: false };
  const base = { actorName: "Ann", traditionLabel: "Sorcery", circleLabel: "Terrestrial", motesSpent: 5, motePoolLabel: "Per", wpSpent: 1, record };
  it("titles with the spell and carries a spell undo with the whole ledger", () => {
    const s = spellCastSpec(base, t);
    expect(s.type).toBe("sorcery.spellCast");
    expect(s.title).toBe("Fire Dart");
    expect(s.lines[0]).toBe("Ann · Sorcery · Terrestrial");
    expect(s.lines).toContain("EX2E.Motes: 5 Per");
    expect(s.lines).toContain("EX2E.Willpower: 1");
    expect(s.payload.undo).toEqual({ kind: "spell", record });
    expect(s.payload.undo.record).not.toBe(record);
  });
  it("leaves the willpower line out when none was spent", () => {
    const s = spellCastSpec({ ...base, wpSpent: 0 }, t);
    expect(s.lines.join()).not.toContain("EX2E.Willpower");
  });
});

describe("spellAttackSpec", () => {
  const hit = { targetName: "Bob", hit: true, hitDV: 2, damageSuccesses: 3, postSoakPool: 5, hardnessStops: false, minApplied: false };
  const miss = { targetName: "Cy", hit: false, hitDV: 6 };
  const base = { actorName: "Ann", spellName: "Fire Dart", pool: 9, successes: 4, damageTypeLabel: "Lethal", ignoresArmor: false };
  it("lists one line per target and marks success when something hit", () => {
    const s = spellAttackSpec({ ...base, targetResults: [hit, miss] }, t);
    expect(s.type).toBe("sorcery.spellAttack");
    expect(s.state).toBe("success");
    expect(s.lines).toContain("Bob: EX2E.Hit (EX2E.DV 2) · 3 Lethal (5d10)");
    expect(s.lines).toContain("Cy: EX2E.Miss (EX2E.DV 6)");
    expect(s.payload).toMatchObject({ hits: 1, targets: 2 });
  });
  it("shows the hardness stop and the minimum damage note", () => {
    const stop = spellAttackSpec({ ...base, targetResults: [{ ...hit, hardnessStops: true }] }, t);
    expect(stop.lines.join()).toContain("EX2E.HardnessStopsAttack");
    expect(stop.state).toBe("failure");
    const min = spellAttackSpec({ ...base, targetResults: [{ ...hit, minApplied: true }] }, t);
    expect(min.lines.join()).toContain("EX2E.SpellMinimumDamage");
  });
  it("says there are no targets, with no state", () => {
    const s = spellAttackSpec({ ...base, targetResults: [] }, t);
    expect(s.lines).toContain("EX2E.SpellAttackNoTargets");
    expect(s.state).toBeNull();
  });
  it("adds the area label and the ignores-armor note only when set", () => {
    const s = spellAttackSpec({ ...base, areaLabel: "Circle - 5 yd", ignoresArmor: true, targetResults: [miss] }, t);
    expect(s.lines).toContain("Circle - 5 yd");
    expect(s.lines).toContain("EX2E.SpellAttackIgnoresArmorNote");
    expect(spellAttackSpec({ ...base, targetResults: [miss] }, t).lines.join()).not.toContain("IgnoresArmor");
  });
});

describe("thaumaturgySpec", () => {
  const base = { procedureName: "Ward", art: "Wards", artDegree: 2, attributeLabel: "Intelligence", difficulty: 3, successes: 4 };
  it("maps success, botch and failure to the state and outcome line", () => {
    expect(thaumaturgySpec({ ...base, success: true, botch: false }, t)).toMatchObject({ state: "success" });
    expect(thaumaturgySpec({ ...base, success: false, botch: true }, t)).toMatchObject({ state: "botch" });
    const f = thaumaturgySpec({ ...base, success: false, botch: false }, t);
    expect(f.state).toBe("failure");
    expect(f.lines.at(-1)).toBe("4 EX2E.Successes · EX2E.ThaummFailure");
    expect(f.type).toBe("sorcery.thaumaturgy");
    expect(f.title).toBe("Ward");
    expect(f.lines).toContain("EX2E.ThaummArt: Wards (EX2E.ThaummDegree 2)");
  });
});

describe("greaterSignSpec", () => {
  it("is a charm-family card with a sign undo", () => {
    const s = greaterSignSpec({ name: "Sign of Battles", icon: "fa-mars", actorName: "Ann", actorId: "a1", itemId: "i1" }, t);
    expect(s.family).toBe("charm");
    expect(s.icon).toBe("fa-solid fa-mars");
    expect(s.lines).toEqual(["Ann", "EX2E.GreaterSignMotesSpent"]);
    expect(s.payload.undo).toEqual({ kind: "sign", record: { actorId: "a1", itemId: "i1" } });
    const f = declarationFields(s, { audience: AUD });
    expect(f.family).toBe("charm");
    expect(f.payload.undo.kind).toBe("sign");
  });
  it("declarationFields stays system family when the spec names none", () => {
    expect(declarationFields({ type: "x", title: "T" }, { audience: AUD }).family).toBe("system");
  });
});

describe("wiring (source pins; Foundry cannot load these modules in Vitest)", () => {
  it("undo.mjs handles the spell and sign kinds with the shared reversal functions", () => {
    const src = read("module/live/undo.mjs");
    expect(src).toContain('undo.kind === "spell"');
    expect(src).toContain("reverseSpellCast(undo.record, actor)");
    expect(src).toContain('undo.kind === "sign"');
    expect(src).toContain("_reverseGreaterSignActivation(actor, item)");
    expect(src).toContain("undoActorId(entry.undo)");
  });
  it("the sign undo needs the permission to remove protected effects", () => {
    expect(read("module/live/undo.mjs")).toContain('undo.kind === "sign" && !ex2eCan("protectedEffects")');
  });
  it("the three roll cards and the sign card go through presentCard and keep their legacy card", () => {
    expect(read("module/rolls/spell-attack.mjs")).toMatch(/presentCard\([\s\S]*spell-attack-result\.hbs/);
    expect(read("module/rolls/thaumaturgy.mjs")).toMatch(/presentCard\([\s\S]*thaumaturgy-result\.hbs/);
    expect(read("module/sheets/actor/character-sheet.mjs")).toMatch(/presentCard\([\s\S]*_renderGreaterSignCard\(item, \{ reversed: false \}\)/);
  });
  it("the Blasphemy alert and the NPC item card stay on chat", () => {
    expect(read("module/rolls/blasphemy.mjs")).not.toContain("presentCard");
    expect(read("module/sheets/actor/npc-sheet.mjs")).not.toContain("presentCard");
  });
});
