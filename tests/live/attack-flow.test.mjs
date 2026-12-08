// tests/live/attack-flow.test.mjs
import { describe, it, expect } from "vitest";
import { runAttackFlow } from "../../module/live/attack-flow.mjs";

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
    expect(types(emitted)).toEqual(["attack.rolled", "attack.defense", "attack.damageRolled", "attack.applied"]);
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
