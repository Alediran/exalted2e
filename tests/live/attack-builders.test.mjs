// tests/live/attack-builders.test.mjs
import { describe, it, expect } from "vitest";
import {
  attackRolledFields, defensePromptFields, defenseResultFields, damagePromptFields,
  damageResultFields, applyPromptFields, appliedFields, knockbackFields, noticeFields, ATTACK_STEP,
  thirdExcAttackerPromptFields, thirdExcDefenderPromptFields, counterattackPromptFields,
} from "../../module/live/builders.mjs";

const t = (key, data) => (data ? `${key}|${JSON.stringify(data)}` : key);
const AUD = ["gm", "p1"];
const attack = {
  actorName: "Ana", weaponName: "Sword", targetName: "Bob", targetId: "t1", pool: 6, successes: 5,
  dice: [{ face: 10 }, { face: 8 }, { face: 2 }], targetDodgeDV: 3, targetParryDV: 4,
};

describe("attack builders", () => {
  it("names the step keys", () => {
    expect(ATTACK_STEP).toEqual({
      DEFEND: "attack.defend", DAMAGE: "attack.damage", APPLY: "attack.apply", KNOCKDOWN: "attack.knockdown",
      THIRD_ATTACKER: "attack.thirdAttacker", THIRD_DEFENDER: "attack.thirdDefender",
      COUNTERATTACK: "attack.counterattack", POST_SOAK: "attack.postSoak",
    });
  });
  it("attackRolledFields is a toast in the attack family", () => {
    const f = attackRolledFields(attack, { flowId: "f1", audience: AUD, t });
    expect(f).toMatchObject({ flowId: "f1", family: "attack", type: "attack.rolled", audience: AUD });
    expect(f.prompt).toBeUndefined();
    expect(f.display.title).toBe('EX2E.LiveAttackRolled|{"actor":"Ana","target":"Bob","weapon":"Sword"}');
    expect(f.display.lines).toEqual(['EX2E.LiveRollSuccesses|{"count":5}', 'EX2E.LiveRollPool|{"pool":6,"dice":"10 8 2"}']);
  });
  it("defensePromptFields offers Dodge, Parry and Take the hit with the DVs", () => {
    const f = defensePromptFields(attack, { flowId: "f1", audience: AUD, t });
    expect(f.type).toBe("attack.defend");
    expect(f.prompt.step).toBe("attack.defend");
    expect(f.prompt.header).toBe('EX2E.LiveDefendHeader|{"actor":"Ana","weapon":"Sword","successes":5}');
    expect(f.prompt.choices).toEqual([
      { id: "dodge", label: 'EX2E.LiveDefendDodge|{"dv":3}' },
      { id: "parry", label: 'EX2E.LiveDefendParry|{"dv":4}' },
      { id: "hit",   label: "EX2E.LiveDefendTakeHit" },
    ]);
    expect(f.payload.stepInput).toEqual({ attack, targetId: "t1" });
  });
  it("defenseResultFields reports a hit, a miss, a perfect defense and Hardness", () => {
    const hit = defenseResultFields({ ...attack, defense: { type: "dodge", dv: 3 } }, { hit: true, threshold: 2, perfectDefense: false, hardnessStops: false }, { flowId: "f1", audience: AUD, t });
    expect(hit.type).toBe("attack.defense");
    expect(hit.display.title).toBe('EX2E.LiveDefenseHit|{"threshold":2}');
    expect(hit.display.lines).toContain('EX2E.LiveDefenseVs|{"successes":5,"type":"dodge","dv":3}');

    const miss = defenseResultFields({ ...attack, successes: 2, defense: { type: "parry", dv: 4 } }, { hit: false, threshold: 0, perfectDefense: false, hardnessStops: false }, { flowId: "f1", audience: AUD, t });
    expect(miss.display.title).toBe('EX2E.LiveDefenseMiss|{"margin":2}');

    const perfect = defenseResultFields({ ...attack, perfectDefenseCharm: "Perfect Dodge", defense: { type: "dodge", dv: 3 } }, { hit: false, threshold: 2, perfectDefense: true, hardnessStops: false }, { flowId: "f1", audience: AUD, t });
    expect(perfect.display.lines).toContain('EX2E.LiveDefensePerfect|{"charm":"Perfect Dodge"}');

    const hard = defenseResultFields({ ...attack, targetHardness: 5, defense: { type: "dodge", dv: 3 } }, { hit: true, threshold: 2, perfectDefense: false, hardnessStops: true, rawDamagePool: 4 }, { flowId: "f1", audience: AUD, t });
    expect(hard.display.lines).toContain('EX2E.LiveHardnessStops|{"pool":4,"hardness":5}');
  });
  it("defenseResultFields adds homing data only on a miss that can still home", () => {
    const base = { ...attack, actorId: "a1", weaponId: "w1", modeIndex: 2, homingAttack: true, defense: { type: "dodge", dv: 9 } };
    const miss = defenseResultFields(base, { hit: false, threshold: 0, perfectDefense: false, hardnessStops: false, showHomingReattack: true }, { flowId: "f1", audience: AUD, t });
    expect(miss.payload.homing).toEqual({ attackerId: "a1", weaponId: "w1", modeIndex: 2, targetId: "t1" });
    const noFlag = defenseResultFields(base, { hit: false, threshold: 0, perfectDefense: false, hardnessStops: false, showHomingReattack: false }, { flowId: "f1", audience: AUD, t });
    expect(noFlag.payload.homing).toBeUndefined();
    const hit = defenseResultFields(base, { hit: true, threshold: 1, perfectDefense: false, hardnessStops: false }, { flowId: "f1", audience: AUD, t });
    expect(hit.payload.homing).toBeUndefined();
  });
  it("damagePromptFields has one choice and carries the step input", () => {
    const input = { attack, targetId: "t1", inputs: { damagePool: 9 } };
    const f = damagePromptFields(attack, { rawDamagePool: 9, effectiveTargetSoak: 3 }, { flowId: "f1", audience: AUD, t, stepInput: input });
    expect(f.type).toBe("attack.damage");
    expect(f.prompt.step).toBe("attack.damage");
    expect(f.prompt.choices).toEqual([{ id: "roll", label: "EX2E.LiveDamageRollChoice" }]);
    expect(f.display.lines).toEqual(['EX2E.LiveDamagePoolLine|{"pool":9,"soak":3}']);
    expect(f.payload.stepInput).toBe(input);
  });
  it("damageResultFields shows the damage and the dice", () => {
    const dmg = { rawDamage: 4, effectivePool: 6, damageResult: { damageTypeLabel: "L", diceDetails: [{ face: 9 }, { face: 3 }] } };
    const f = damageResultFields(attack, dmg, { flowId: "f1", audience: AUD, t });
    expect(f.type).toBe("attack.damageRolled");
    expect(f.display.title).toBe('EX2E.LiveDamageRolled|{"damage":4,"type":"L"}');
    expect(f.display.lines).toEqual(['EX2E.LiveRollPool|{"pool":6,"dice":"9 3"}']);
  });
  it("applyPromptFields asks the defender side to apply", () => {
    const stepInput = { attack, targetId: "t1", rawDamage: 4, damageType: "lethal", effectivePool: 6 };
    const f = applyPromptFields(attack, { rawDamage: 4, damageTypeLabel: "L" }, { flowId: "f1", audience: AUD, t, stepInput });
    expect(f.type).toBe("attack.apply");
    expect(f.prompt.step).toBe("attack.apply");
    expect(f.prompt.choices).toEqual([{ id: "apply", label: 'EX2E.LiveApplyChoice|{"damage":4,"type":"L"}' }]);
  });
  it("appliedFields and knockbackFields", () => {
    const a = appliedFields({ rawDamage: 4, targetName: "Bob" }, "L", { flowId: "f1", audience: AUD, t });
    expect(a.type).toBe("attack.applied");
    expect(a.display.title).toBe('EX2E.LiveDamageApplied|{"target":"Bob","damage":4,"type":"L"}');

    const k = knockbackFields({ fired: true, distance: 3, stunFired: true, knockdownPending: true }, "Bob", { flowId: "f1", audience: AUD, t });
    expect(k.type).toBe("attack.knockback");
    expect(k.display.lines).toEqual([
      'EX2E.LiveKnockbackFired|{"distance":3}', 'EX2E.LiveStunned|{"target":"Bob"}', 'EX2E.LiveKnockdownPending|{"target":"Bob"}',
    ]);
    expect(knockbackFields(null, "Bob", { flowId: "f1", audience: AUD, t })).toBeNull();
  });
  it("noticeFields is a plain toast", () => {
    const n = noticeFields("EX2E.LiveDamageNone", null, { flowId: "f1", audience: AUD, t });
    expect(n).toMatchObject({ family: "attack", type: "attack.notice", flowId: "f1" });
    expect(n.display.title).toBe("EX2E.LiveDamageNone");
  });
});

describe("applied event carries undo data", () => {
  it("holds the health snapshot and the target", () => {
    const applied = { rawDamage: 4, targetName: "Bob", targetId: "t1", healthBefore: { damage: { lethal: 1 } } };
    const f = appliedFields(applied, "L", { flowId: "f1", audience: ["u1"], t });
    expect(f.payload.undo).toEqual({ kind: "damage", targetId: "t1", targetName: "Bob", before: { damage: { lethal: 1 } } });
  });
  it("has no undo data when the snapshot is missing", () => {
    const f = appliedFields({ rawDamage: 4, targetName: "Bob", targetId: "t1" }, "L", { flowId: "f1", audience: ["u1"], t });
    expect(f.payload.undo).toBeUndefined();
  });
});

describe("Third Excellency prompts", () => {
  const defended = { ...attack, defense: { type: "dodge", dv: 4 } };
  it("attacker prompt offers reroll and pass with the step input", () => {
    const f = thirdExcAttackerPromptFields(attack, { flowId: "f1", audience: AUD, t, stepInput: { attack, targetId: "t1" } });
    expect(f).toMatchObject({ flowId: "f1", family: "attack", type: "attack.thirdAttacker", audience: AUD });
    expect(f.prompt.step).toBe("attack.thirdAttacker");
    expect(f.prompt.header).toBe('EX2E.LiveThirdAttackerHeader|{"actor":"Ana","successes":5}');
    expect(f.prompt.choices.map(c => c.id)).toEqual(["reroll", "pass"]);
    expect(f.payload.stepInput).toEqual({ attack, targetId: "t1" });
  });
  it("defender prompt offers bump and pass and names the target and DV", () => {
    const f = thirdExcDefenderPromptFields(defended, { flowId: "f1", audience: AUD, t });
    expect(f).toMatchObject({ family: "attack", type: "attack.thirdDefender" });
    expect(f.prompt.step).toBe("attack.thirdDefender");
    expect(f.prompt.header).toBe('EX2E.LiveThirdDefenderHeader|{"actor":"Bob","dv":4}');
    expect(f.prompt.choices.map(c => c.id)).toEqual(["bump", "pass"]);
    expect(f.payload.stepInput).toEqual({ attack: defended, targetId: "t1" });
  });
  it("does not show the charm cost", () => {
    const a = thirdExcAttackerPromptFields(attack, { flowId: "f1", audience: AUD, t });
    expect(JSON.stringify(a)).not.toMatch(/Cost|mote/i);
  });
});
