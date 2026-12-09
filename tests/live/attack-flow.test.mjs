// tests/live/attack-flow.test.mjs
import { describe, it, expect } from "vitest";
import { runAttackFlow, attackerThirdEligible } from "../../module/live/attack-flow.mjs";

const t = (key, data) => (data ? `${key}|${JSON.stringify(data)}` : key);

// A scripted fake of the facade. `script` maps a prompt step to the answer and the step result.
function makeDeps({ script, autoApply = false, canWrite = false } = {}) {
  const emitted = [];
  const asked = [];
  const local = [];
  const queue = new Map();
  const flows = { created: [], create(o) { const f = { id: "flow1", ...o }; this.created.push(f); return f; }, update() {}, end() { this.ended = true; } };
  const live = {
    flows,
    emit: async f => { emitted.push(f); },
    ask: async f => {
      asked.push(f);
      const s = script[f.prompt.step].shift();
      queue.set(f.prompt.step, s);
      return { choice: s.choice ?? "x", answeredBy: "u1", cancelled: !!s.cancelled };
    },
    awaitResult: async (_flowId, step) => queue.get(step).result,
    runStepLocal: async (key, input) => { local.push([key, input]); return script[key + ":local"]; },
  };
  const deps = {
    live, t, selfId: "u1", showDice: async () => {},
    audiences: { all: ["u1", "gm"], attacker: ["u1", "gm"], defender: ["d1", "gm"] },
    autoApply: () => autoApply, canWrite: () => canWrite,
  };
  return { deps, emitted, asked, local, flows };
}

const attack = {
  actorName: "Ana", weaponName: "Sword", targetName: "Bob", targetId: "t1", pool: 6, successes: 5,
  dice: [{ face: 10 }], targetDodgeDV: 3, targetParryDV: 4, weaponDamage: 4, strengthValue: 0, addStrength: false,
  targetSoak: 1, damageType: "lethal", overwhelming: 1, postSoakDamageDice: 0, minimumDamage: 0, rawDamageBonus: 0,
};
const defended = { ...attack, defense: { type: "dodge", dv: 3 } };
const types = emitted => emitted.map(e => e.type);

describe("runAttackFlow", () => {
  it("runs the full chain: defend, damage, apply, apply result", async () => {
    const dmg = { rawDamage: 4, effectivePool: 5, effectiveDamageType: "lethal", damageResult: { damageTypeLabel: "L", diceDetails: [{ face: 9 }] } };
    const { deps, emitted, asked, flows } = makeDeps({ script: {
      "attack.defend":  [{ choice: "dodge", result: { value: defended } }],
      "attack.damage":  [{ choice: "roll",  result: { value: dmg } }],
      "attack.apply":   [{ choice: "apply", result: { value: { rawDamage: 4, targetName: "Bob", knockback: null } } }],
    } });
    await runAttackFlow(deps, { attack, diceRoll: { id: "r" } });
    expect(asked.map(a => a.prompt.step)).toEqual(["attack.defend", "attack.damage", "attack.apply"]);
    expect(types(emitted)).toEqual(["attack.rolled", "attack.defense", "flow.lock", "attack.damageRolled", "attack.applied"]);
    expect(asked[0].audience).toEqual(["d1", "gm"]);
    expect(asked[1].audience).toEqual(["u1", "gm"]);
    expect(asked[2].audience).toEqual(["d1", "gm"]);
    expect(flows.ended).toBe(true);
  });

  it("builds the damage step input from the outcome", async () => {
    const { deps, asked } = makeDeps({ script: {
      "attack.defend": [{ result: { value: defended } }],
      "attack.damage": [{ cancelled: true }],
    } });
    await runAttackFlow(deps, { attack, diceRoll: null });
    const input = asked[1].payload.stepInput;
    expect(input.targetId).toBe("t1");
    expect(input.inputs).toMatchObject({
      damagePool: 4 + 2, damageType: "lethal", overwhelming: 1, postSoakDice: 0, minimumDamage: 0,
      rawDamageBonus: 0, postSoakDamageMultiplier: 1, damageSuccessMultiplier: 1,
      ignoreSoak: false, spiritAggravatedDamage: false, soak: 1, targetId: "t1",
    });
  });

  it("ends after a miss without a damage prompt", async () => {
    const missed = { ...attack, successes: 2, defense: { type: "dodge", dv: 3 } };
    const { deps, emitted, asked } = makeDeps({ script: { "attack.defend": [{ result: { value: missed } }] } });
    await runAttackFlow(deps, { attack, diceRoll: null });
    expect(asked).toHaveLength(1);
    expect(types(emitted)).toEqual(["attack.rolled", "attack.defense"]);
  });

  it("asks again when the answerer backs out of the defense dialog", async () => {
    const { deps, emitted, asked } = makeDeps({ script: {
      "attack.defend": [{ result: { value: null } }, { result: { value: { ...attack, successes: 1, defense: { type: "parry", dv: 4 } } } }],
    } });
    await runAttackFlow(deps, { attack, diceRoll: null });
    expect(asked).toHaveLength(2);
    expect(types(emitted)).toEqual(["attack.rolled", "attack.notice", "attack.defense"]);
  });

  it("ends with a notice when the defense prompt is cancelled", async () => {
    const { deps, emitted } = makeDeps({ script: { "attack.defend": [{ cancelled: true }] } });
    await runAttackFlow(deps, { attack, diceRoll: null });
    expect(types(emitted)).toEqual(["attack.rolled", "attack.notice"]);
    expect(emitted[1].display.title).toBe("EX2E.LiveAttackCancelled");
  });

  it("ends with a notice on a timed-out or failed step", async () => {
    const timed = makeDeps({ script: { "attack.defend": [{ result: { timedOut: true } }] } });
    await runAttackFlow(timed.deps, { attack, diceRoll: null });
    expect(timed.emitted.at(-1).display.title).toBe("EX2E.LiveStepTimedOut");

    const failed = makeDeps({ script: { "attack.defend": [{ result: { value: null, error: "boom" } }] } });
    await runAttackFlow(failed.deps, { attack, diceRoll: null });
    expect(failed.emitted.at(-1).display.title).toBe('EX2E.LiveStepFailed|{"error":"boom"}');
  });

  it("applies locally when auto-apply is on and the owner can write", async () => {
    const dmg = { rawDamage: 4, effectivePool: 5, effectiveDamageType: "lethal", damageResult: { damageTypeLabel: "L", diceDetails: [] } };
    const { deps, asked, local, emitted } = makeDeps({ autoApply: true, canWrite: true, script: {
      "attack.defend": [{ result: { value: defended } }],
      "attack.damage": [{ result: { value: dmg } }],
      "attack.apply:local": { rawDamage: 4, targetName: "Bob", knockback: null },
    } });
    await runAttackFlow(deps, { attack, diceRoll: null });
    expect(asked.map(a => a.prompt.step)).toEqual(["attack.defend", "attack.damage"]);
    expect(local.map(l => l[0])).toEqual(["attack.apply"]);
    expect(types(emitted).at(-1)).toBe("attack.applied");
  });

  it("asks the defender side to apply when auto-apply is on but the owner cannot write", async () => {
    const dmg = { rawDamage: 4, effectivePool: 5, effectiveDamageType: "lethal", damageResult: { damageTypeLabel: "L", diceDetails: [] } };
    const { deps, asked, local } = makeDeps({ autoApply: true, canWrite: false, script: {
      "attack.defend": [{ result: { value: defended } }],
      "attack.damage": [{ result: { value: dmg } }],
      "attack.apply":  [{ result: { value: { rawDamage: 4, targetName: "Bob", knockback: null } } }],
    } });
    await runAttackFlow(deps, { attack, diceRoll: null });
    expect(asked.map(a => a.prompt.step)).toEqual(["attack.defend", "attack.damage", "attack.apply"]);
    expect(local).toHaveLength(0);
  });

  it("shows knockback and asks for a knockdown resist when it is pending", async () => {
    const dmg = { rawDamage: 4, effectivePool: 5, effectiveDamageType: "lethal", damageResult: { damageTypeLabel: "L", diceDetails: [] } };
    const kb = { fired: true, distance: 2, stunFired: false, knockdownPending: true, knockdownResolution: null };
    const { deps, asked, emitted } = makeDeps({ script: {
      "attack.defend":    [{ result: { value: defended } }],
      "attack.damage":    [{ result: { value: dmg } }],
      "attack.apply":     [{ result: { value: { rawDamage: 4, targetName: "Bob", knockback: kb } } }],
      "attack.knockdown": [{ result: { value: { passed: false } } }],
    } });
    await runAttackFlow(deps, { attack, diceRoll: null });
    expect(asked.map(a => a.prompt.step).at(-1)).toBe("attack.knockdown");
    expect(types(emitted)).toContain("attack.knockback");
    expect(emitted.at(-1).display.title).toBe('EX2E.LiveKnockdownFailed|{"target":"Bob"}');
  });

  it("ends with no damage when the damage step rolls nothing", async () => {
    const { deps, emitted } = makeDeps({ script: {
      "attack.defend": [{ result: { value: defended } }],
      "attack.damage": [{ result: { value: null } }],
    } });
    await runAttackFlow(deps, { attack, diceRoll: null });
    expect(emitted.at(-1).display.title).toBe("EX2E.LiveDamageNone");
  });
});

describe("attackerThirdEligible (Step 4 gate before any defense)", () => {
  const ok = { attackerHasThirdExc: true };
  it("needs the charm and no Excellency dice or successes", () => {
    expect(attackerThirdEligible(ok)).toBe(true);
    expect(attackerThirdEligible({})).toBe(false);
    expect(attackerThirdEligible(null)).toBe(false);
    expect(attackerThirdEligible({ ...ok, firstExcDice: 2 })).toBe(false);
    expect(attackerThirdEligible({ ...ok, secondExcSuccesses: 1 })).toBe(false);
  });
  it("is done once the attacker used it or passed", () => {
    expect(attackerThirdEligible({ ...ok, thirdExcUsedByAttacker: true })).toBe(false);
    expect(attackerThirdEligible({ ...ok, step4Passed: true })).toBe(false);
  });
});

describe("runAttackFlow: Third Excellency steps (Step 4 before the defense, Step 5 after)", () => {
  const steps = asked => asked.map(a => a.prompt.step);
  const atkExc = { ...attack, attackerHasThirdExc: true, attackerExcKey: "melee" };
  const bothExc = { ...atkExc, defenderHasThirdExc: true, defenderExcKey: "dodge" };
  const defExc = { ...attack, defenderHasThirdExc: true, defenderExcKey: "dodge" };
  const dodge = a => ({ ...a, defense: { type: "dodge", dv: 3 } });

  it("asks the attacker side first, then the defender sees the rerolled attack", async () => {
    const rerolled = { ...atkExc, thirdExcUsedByAttacker: true, successes: 6 };
    const { deps, asked, emitted } = makeDeps({ script: {
      "attack.thirdAttacker": [{ choice: "reroll", result: { value: rerolled } }],
      "attack.defend":        [{ result: { value: dodge(rerolled) } }],
      "attack.damage":        [{ cancelled: true }],
    } });
    await runAttackFlow(deps, { attack: atkExc, diceRoll: null });
    expect(steps(asked)).toEqual(["attack.thirdAttacker", "attack.defend", "attack.damage"]);
    expect(asked[0].audience).toEqual(["u1", "gm"]);
    expect(asked[0].payload.stepInput.attack).toBe(atkExc);
    expect(asked[1].payload.stepInput.attack).toBe(rerolled);      // the defender sees the new successes
    expect(types(emitted)).toEqual(["attack.rolled", "attack.defense", "attack.notice"]);
    expect(emitted[1].display.lines[0]).toContain('"successes":6');
  });

  it("goes on to the defense after the attacker passes", async () => {
    const passed = { ...atkExc, step4Passed: true };
    const { deps, asked, emitted } = makeDeps({ script: {
      "attack.thirdAttacker": [{ choice: "pass", result: { value: passed } }],
      "attack.defend":        [{ result: { value: dodge(passed) } }],
      "attack.damage":        [{ cancelled: true }],
    } });
    await runAttackFlow(deps, { attack: atkExc, diceRoll: null });
    expect(steps(asked)).toEqual(["attack.thirdAttacker", "attack.defend", "attack.damage"]);
    expect(types(emitted)).toContain("attack.defense");
  });

  it("skips Step 4 when the attacker is not eligible", async () => {
    const { deps, asked } = makeDeps({ script: {
      "attack.defend": [{ result: { value: dodge(attack) } }],
      "attack.damage": [{ cancelled: true }],
    } });
    await runAttackFlow(deps, { attack: { ...atkExc, firstExcDice: 2 }, diceRoll: null });
    expect(steps(asked)).toEqual(["attack.defend", "attack.damage"]);
  });

  it("runs Step 4, defense, Step 5 in that order, with the bumped DV in the result", async () => {
    const attackerDone = { ...bothExc, step4Passed: true };
    const bumped = { ...dodge(attackerDone), thirdExcUsedByDefender: true, defense: { type: "dodge", dv: 9 } };
    const { deps, asked, emitted } = makeDeps({ script: {
      "attack.thirdAttacker": [{ choice: "pass", result: { value: attackerDone } }],
      "attack.defend":        [{ result: { value: dodge(attackerDone) } }],
      "attack.thirdDefender": [{ choice: "bump", result: { value: bumped } }],
    } });
    await runAttackFlow(deps, { attack: bothExc, diceRoll: null });
    expect(steps(asked)).toEqual(["attack.thirdAttacker", "attack.defend", "attack.thirdDefender"]);
    expect(asked[2].audience).toEqual(["d1", "gm"]);
    expect(types(emitted)).toEqual(["attack.rolled", "attack.defense"]);
    expect(emitted[1].payload.hit).toBe(false);
    expect(emitted[1].display.lines[0]).toContain('"dv":9');
  });

  it("asks only the defender when only the defender has a Third Excellency", async () => {
    const passed = { ...dodge(defExc), step5Passed: true };
    const { deps, asked } = makeDeps({ script: {
      "attack.defend":        [{ result: { value: dodge(defExc) } }],
      "attack.thirdDefender": [{ choice: "pass", result: { value: passed } }],
      "attack.damage":        [{ cancelled: true }],
    } });
    await runAttackFlow(deps, { attack: defExc, diceRoll: null });
    expect(steps(asked)).toEqual(["attack.defend", "attack.thirdDefender", "attack.damage"]);
  });

  it("asks again when the charm could not be paid for (attack comes back unchanged)", async () => {
    const used = { ...atkExc, thirdExcUsedByAttacker: true };
    const { deps, asked } = makeDeps({ script: {
      "attack.thirdAttacker": [
        { choice: "reroll", result: { value: atkExc } },
        { choice: "reroll", result: { value: used } },
      ],
      "attack.defend": [{ result: { value: dodge(used) } }],
      "attack.damage": [{ cancelled: true }],
    } });
    await runAttackFlow(deps, { attack: atkExc, diceRoll: null });
    expect(steps(asked)).toEqual(["attack.thirdAttacker", "attack.thirdAttacker", "attack.defend", "attack.damage"]);
  });

  it("ends with the cancelled notice when the Step 4 prompt is cancelled", async () => {
    const { deps, emitted, flows } = makeDeps({ script: { "attack.thirdAttacker": [{ cancelled: true }] } });
    await runAttackFlow(deps, { attack: atkExc, diceRoll: null });
    expect(types(emitted)).toEqual(["attack.rolled", "attack.notice"]);
    expect(emitted[1].display.title).toBe("EX2E.LiveAttackCancelled");
    expect(flows.ended).toBe(true);
  });

  it("ends with a notice when the Step 5 step fails", async () => {
    const { deps, emitted } = makeDeps({ script: {
      "attack.defend":        [{ result: { value: dodge(defExc) } }],
      "attack.thirdDefender": [{ choice: "bump", result: { value: null, error: "boom" } }],
    } });
    await runAttackFlow(deps, { attack: defExc, diceRoll: null });
    expect(emitted.at(-1).display.title).toBe('EX2E.LiveStepFailed|{"error":"boom"}');
    expect(types(emitted)).not.toContain("attack.defense");
  });
});
