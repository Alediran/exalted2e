// tests/live/attack-flow-undo.test.mjs
// Undo of a Third Excellency activation rewinds the ephemeral attack flow (until damage starts).
// Order: Step 4 (attacker) -> defense -> Step 5 (defender) -> damage.
import { describe, it, expect } from "vitest";
import { runAttackFlow } from "../../module/live/attack-flow.mjs";

const t = (key, data) => (data ? `${key}|${JSON.stringify(data)}` : key);

// A prompt spec may carry `undoStep`: while that prompt is open, an undo of that step arrives.
// A prompt spec may carry `undoDuringResult`: the undo arrives while the flow waits for the step result.
function makeDeps(script) {
  const emitted = [], asked = [], cancelCalls = [];
  const listeners = new Map();
  const results = new Map();
  let cancelled = false;
  const live = {
    flows: { create: o => ({ id: "flow1", ...o }), update() {}, end() { this.ended = true; } },
    emit: async f => { emitted.push(f); },
    ask: async f => {
      asked.push(f);
      cancelled = false;
      const s = script[f.prompt.step].shift();
      results.set(f.prompt.step, s);
      if (s.undoStep) listeners.get("flow1")?.({ step: s.undoStep });
      if (cancelled || s.cancelled) return { choice: null, answeredBy: null, cancelled: true };
      return { choice: s.choice ?? "x", answeredBy: "u1", cancelled: false };
    },
    awaitResult: async (_f, step) => {
      const s = results.get(step);
      if (s.undoDuringResult) listeners.get("flow1")?.({ step: s.undoDuringResult });
      return s.result;
    },
    cancelPrompt: id => { cancelCalls.push(id); cancelled = true; },
    onFlowUndo: (id, fn) => { listeners.set(id, fn); return () => listeners.delete(id); },
    fire: step => listeners.get("flow1")?.({ step }),
    runStepLocal: async () => null,
  };
  const deps = {
    live, t, selfId: "u1", showDice: async () => {},
    audiences: { all: ["u1", "gm"], attacker: ["u1", "gm"], defender: ["d1", "gm"] },
    autoApply: () => false, canWrite: () => false,
  };
  return { deps, emitted, asked, cancelCalls, live, listeners };
}

const attack = {
  actorName: "Ana", weaponName: "Sword", targetName: "Bob", targetId: "t1", pool: 6, successes: 5,
  dice: [{ face: 10 }], targetDodgeDV: 3, targetParryDV: 4, weaponDamage: 4, strengthValue: 0, addStrength: false,
  targetSoak: 1, damageType: "lethal", overwhelming: 1, postSoakDamageDice: 0, minimumDamage: 0, rawDamageBonus: 0,
};
const both = { ...attack, attackerHasThirdExc: true, attackerExcKey: "melee", defenderHasThirdExc: true, defenderExcKey: "dodge" };
const rerolled = { ...both, thirdExcUsedByAttacker: true, successes: 7 };
const passed4 = { ...both, step4Passed: true };
const dodge = a => ({ ...a, defense: { type: "dodge", dv: 3 } });
const bumped = a => ({ ...a, thirdExcUsedByDefender: true, defense: { type: "dodge", dv: 5 } });
const passed5 = a => ({ ...a, step5Passed: true });
const steps = asked => asked.map(a => a.prompt.step);
const types = emitted => emitted.map(e => e.type);

describe("runAttackFlow: undo of a Third Excellency", () => {
  it("undo of Step 5 during the damage prompt asks Step 5 again with the defended attack", async () => {
    const { deps, asked, emitted, cancelCalls, listeners } = makeDeps({
      "attack.thirdAttacker": [{ choice: "reroll", result: { value: rerolled } }],
      "attack.defend":        [{ result: { value: dodge(rerolled) } }],
      "attack.thirdDefender": [{ choice: "bump", result: { value: bumped(dodge(rerolled)) } }, { choice: "pass", result: { value: passed5(dodge(rerolled)) } }],
      "attack.damage":        [{ undoStep: 5 }, { cancelled: true }],
    });
    await runAttackFlow(deps, { attack: both, diceRoll: null });
    expect(steps(asked)).toEqual(["attack.thirdAttacker", "attack.defend", "attack.thirdDefender", "attack.damage", "attack.thirdDefender", "attack.damage"]);
    expect(cancelCalls).toEqual(["flow1"]);
    expect(asked[4].payload.stepInput.attack.defense.dv).toBe(3);   // the pre-bump attack, defense kept
    expect(asked[4].payload.stepInput.attack.thirdExcUsedByDefender).toBeUndefined();
    expect(emitted.some(e => e.display.title === "EX2E.LiveThirdExcUndone")).toBe(true);
    expect(types(emitted)).not.toContain("flow.lock");            // damage never started
    expect(listeners.size).toBe(0);                                // listener removed when the flow ends
  });

  it("undo of Step 4 while the defense prompt is open asks Step 4 again with the original attack", async () => {
    const { deps, asked, cancelCalls } = makeDeps({
      "attack.thirdAttacker": [{ choice: "reroll", result: { value: rerolled } }, { choice: "pass", result: { value: passed4 } }],
      "attack.defend":        [{ undoStep: 4 }, { result: { value: dodge(passed4) } }],
      "attack.thirdDefender": [{ choice: "pass", result: { value: passed5(dodge(passed4)) } }],
      "attack.damage":        [{ cancelled: true }],
    });
    await runAttackFlow(deps, { attack: both, diceRoll: null });
    expect(steps(asked)).toEqual(["attack.thirdAttacker", "attack.defend", "attack.thirdAttacker", "attack.defend", "attack.thirdDefender", "attack.damage"]);
    expect(cancelCalls).toEqual(["flow1"]);
    expect(asked[2].payload.stepInput.attack).toBe(both);
  });

  it("undo of Step 4 at the Step 5 prompt drops the defense and restarts from Step 4", async () => {
    const { deps, asked } = makeDeps({
      "attack.thirdAttacker": [{ choice: "reroll", result: { value: rerolled } }, { choice: "pass", result: { value: passed4 } }],
      "attack.defend":        [{ result: { value: dodge(rerolled) } }, { result: { value: dodge(passed4) } }],
      "attack.thirdDefender": [{ undoStep: 4 }, { choice: "pass", result: { value: passed5(dodge(passed4)) } }],
      "attack.damage":        [{ cancelled: true }],
    });
    await runAttackFlow(deps, { attack: both, diceRoll: null });
    expect(steps(asked)).toEqual(["attack.thirdAttacker", "attack.defend", "attack.thirdDefender", "attack.thirdAttacker", "attack.defend", "attack.thirdDefender", "attack.damage"]);
    expect(asked[3].payload.stepInput.attack).toBe(both);
  });

  it("undo of Step 4 after Step 5 (at the damage prompt) drops Step 5 and restarts from Step 4", async () => {
    const { deps, asked } = makeDeps({
      "attack.thirdAttacker": [{ choice: "reroll", result: { value: rerolled } }, { choice: "pass", result: { value: passed4 } }],
      "attack.defend":        [{ result: { value: dodge(rerolled) } }, { result: { value: dodge(passed4) } }],
      "attack.thirdDefender": [{ choice: "bump", result: { value: bumped(dodge(rerolled)) } }, { choice: "pass", result: { value: passed5(dodge(passed4)) } }],
      "attack.damage":        [{ undoStep: 4 }, { cancelled: true }],
    });
    await runAttackFlow(deps, { attack: both, diceRoll: null });
    expect(steps(asked)).toEqual([
      "attack.thirdAttacker", "attack.defend", "attack.thirdDefender", "attack.damage",
      "attack.thirdAttacker", "attack.defend", "attack.thirdDefender", "attack.damage"]);
    expect(asked[4].payload.stepInput.attack).toBe(both);
  });

  it("an undo of the step the flow is still waiting on is ignored (nothing to rewind yet)", async () => {
    const { deps, asked, cancelCalls } = makeDeps({
      "attack.thirdAttacker": [{ choice: "reroll", undoDuringResult: 4, result: { value: rerolled } }],
      "attack.defend":        [{ result: { value: dodge(rerolled) } }],
      "attack.thirdDefender": [{ choice: "pass", result: { value: passed5(dodge(rerolled)) } }],
      "attack.damage":        [{ cancelled: true }],
    });
    await runAttackFlow(deps, { attack: both, diceRoll: null });
    expect(cancelCalls).toEqual([]);
    expect(steps(asked)).toEqual(["attack.thirdAttacker", "attack.defend", "attack.thirdDefender", "attack.damage"]);
  });

  it("locks when the damage prompt is answered: a later undo does nothing", async () => {
    const dmg = { rawDamage: 0, effectivePool: 1, effectiveDamageType: "lethal", damageResult: { damageTypeLabel: "L", diceDetails: [] } };
    const { deps, asked, emitted, live, cancelCalls } = makeDeps({
      "attack.thirdAttacker": [{ choice: "reroll", result: { value: rerolled } }],
      "attack.defend":        [{ result: { value: dodge(rerolled) } }],
      "attack.thirdDefender": [{ choice: "bump", result: { value: bumped(dodge(rerolled)) } }],
      "attack.damage":        [{ choice: "roll", result: { value: dmg } }],
    });
    const origEmit = live.emit;
    live.emit = async f => {
      await origEmit(f);
      if (f.type === "flow.lock") { live.fire(4); live.fire(5); }   // undo right after the lock
    };
    await runAttackFlow(deps, { attack: both, diceRoll: null });
    expect(steps(asked)).toEqual(["attack.thirdAttacker", "attack.defend", "attack.thirdDefender", "attack.damage"]);
    expect(cancelCalls).toEqual([]);
    const lock = emitted.find(e => e.type === "flow.lock");
    expect(lock.payload).toEqual({ flowId: "flow1" });
    expect(lock.audience).toEqual(["u1", "gm"]);
    expect(types(emitted).indexOf("flow.lock")).toBeLessThan(types(emitted).indexOf("attack.damageRolled"));
  });

  it("an undo for a step this flow never took (another flow) does nothing", async () => {
    const { deps, asked, cancelCalls } = makeDeps({
      "attack.thirdAttacker": [{ undoStep: 5, choice: "pass", result: { value: passed4 } }],
      "attack.defend":        [{ result: { value: dodge(passed4) } }],
      "attack.thirdDefender": [{ choice: "pass", result: { value: passed5(dodge(passed4)) } }],
      "attack.damage":        [{ cancelled: true }],
    });
    await runAttackFlow(deps, { attack: both, diceRoll: null });
    expect(cancelCalls).toEqual([]);
    expect(steps(asked)).toEqual(["attack.thirdAttacker", "attack.defend", "attack.thirdDefender", "attack.damage"]);
  });

  it("works when the facade has no onFlowUndo (older fakes)", async () => {
    const { deps, asked, live } = makeDeps({
      "attack.defend": [{ result: { value: dodge(attack) } }],
      "attack.damage": [{ cancelled: true }],
    });
    delete live.onFlowUndo;
    await runAttackFlow(deps, { attack, diceRoll: null });
    expect(steps(asked)).toEqual(["attack.defend", "attack.damage"]);
  });
});

describe("runAttackFlow: undo keeps the Step 9 result", () => {
  const base4 = { ...both, defenderHasCounterattack: true, step4Passed: true };
  const defended = dodge(base4);
  const used5 = { ...defended, thirdExcUsedByDefender: true };   // still a hit: DV unchanged
  const flagsOf = v => Object.fromEntries(["counterattackTriggered", "counterattackCharm", "step9Passed"].filter(k => v[k] !== undefined).map(k => [k, v[k]]));
  const run = async (step9Answer) => {
    const m = makeDeps({
      "attack.thirdAttacker": [],
      "attack.defend":        [{ result: { value: defended } }],
      "attack.thirdDefender": [{ choice: "bump", result: { value: used5 } }, { choice: "pass", result: { value: { ...passed5(defended), ...flagsOf(step9Answer.result.value) } } }],   // the real handler spreads the attack it was given
      "attack.counterattack": [step9Answer],
      "attack.damage":        [{ undoStep: 5 }, { cancelled: true }],
    });
    await runAttackFlow(m.deps, { attack: base4, diceRoll: null });
    return m;
  };
  it("undo of Step 5 after a counterattack fired does not ask Step 9 again", async () => {
    const { asked } = await run({ choice: "counter", result: { value: { ...used5, counterattackTriggered: true, counterattackCharm: "Reflex" } } });
    expect(steps(asked).filter(s => s === "attack.counterattack")).toHaveLength(1);
    const lastDamage = asked.filter(a => a.prompt.step === "attack.damage").at(-1);
    const reasked = asked.filter(a => a.prompt.step === "attack.thirdDefender")[1];
    expect(reasked.payload.stepInput.attack.counterattackTriggered).toBe(true);   // carried into the rewound attack
    expect(reasked.payload.stepInput.attack.counterattackCharm).toBe("Reflex");
    expect(lastDamage.payload.stepInput.attack.counterattackTriggered).toBe(true);
    expect(lastDamage.payload.stepInput.attack.counterattackCharm).toBe("Reflex");
    expect(lastDamage.payload.stepInput.attack.thirdExcUsedByDefender).toBeUndefined();   // still rewound
  });
  it("undo of Step 5 after Step 9 was passed keeps step9Passed", async () => {
    const { asked } = await run({ choice: "pass", result: { value: { ...used5, step9Passed: true } } });
    expect(steps(asked).filter(s => s === "attack.counterattack")).toHaveLength(1);
    expect(asked.filter(a => a.prompt.step === "attack.thirdDefender")[1].payload.stepInput.attack.step9Passed).toBe(true);
  });
});
