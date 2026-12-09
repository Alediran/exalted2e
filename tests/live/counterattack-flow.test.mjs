// tests/live/counterattack-flow.test.mjs
// Step 9 in runAttackFlow, against a scripted fake of the live facade.
import { describe, it, expect } from "vitest";
import { runAttackFlow } from "../../module/live/attack-flow.mjs";
import { counterattackPromptFields } from "../../module/live/builders.mjs";

const t = (key, data) => (data ? `${key}|${JSON.stringify(data)}` : key);

function makeDeps({ script }) {
  const emitted = [];
  const asked = [];
  const queue = new Map();
  const live = {
    flows: { create(o) { return { id: "flow1", ...o }; }, update() {}, end() {} },
    emit: async f => { emitted.push(f); },
    ask: async f => {
      asked.push(f);
      const s = script[f.prompt.step].shift();
      queue.set(f.prompt.step, s);
      return { choice: s.choice ?? "x", answeredBy: "u1", cancelled: !!s.cancelled };
    },
    awaitResult: async (_flowId, step) => queue.get(step).result,
    runStepLocal: async () => null,
  };
  const deps = {
    live, t, selfId: "u1", showDice: async () => {},
    audiences: { all: ["u1", "gm"], attacker: ["u1", "gm"], defender: ["d1", "gm"] },
    autoApply: () => false, canWrite: () => false,
  };
  return { deps, emitted, asked };
}

const attack = {
  actorName: "Ana", weaponName: "Sword", targetName: "Bob", targetId: "t1", pool: 6, successes: 5,
  dice: [{ face: 10 }], targetDodgeDV: 3, targetParryDV: 4, weaponDamage: 4, strengthValue: 0, addStrength: false,
  targetSoak: 1, damageType: "lethal", overwhelming: 1, postSoakDamageDice: 0, minimumDamage: 0, rawDamageBonus: 0,
};
const types = emitted => emitted.map(e => e.type);
const steps = asked => asked.map(a => a.prompt.step);

describe("counterattackPromptFields", () => {
  const defended = { ...attack, defense: { type: "dodge", dv: 4 } };
  it("is a defender prompt with counter and pass, naming both sides", () => {
    const f = counterattackPromptFields(defended, { flowId: "f1", audience: ["gm"], t });
    expect(f).toMatchObject({ flowId: "f1", family: "attack", type: "attack.counterattack", audience: ["gm"] });
    expect(f.prompt.step).toBe("attack.counterattack");
    expect(f.prompt.header).toBe('EX2E.LiveCounterattackHeader|{"defender":"Bob","attacker":"Ana"}');
    expect(f.prompt.choices).toEqual([
      { id: "counter", label: "EX2E.LiveCounterattackButton" },
      { id: "pass", label: "EX2E.LiveCounterattackPass" },
    ]);
    expect(f.payload.stepInput).toEqual({ attack: defended, targetId: "t1" });
  });
  it("uses a given stepInput", () => {
    const stepInput = { attack: defended, targetId: "t9" };
    expect(counterattackPromptFields(defended, { flowId: "f1", audience: [], t, stepInput }).payload.stepInput).toBe(stepInput);
  });
});

describe("runAttackFlow: Step 9 Counterattack", () => {
  const withCounter = { ...attack, defenderHasCounterattack: true };
  const dodged = { ...withCounter, defense: { type: "dodge", dv: 3 } };

  it("asks the defender side, then offers damage once the counterattack fired", async () => {
    const fired = { ...dodged, counterattackTriggered: true, counterattackCharm: "Reflex" };
    const { deps, asked, emitted } = makeDeps({ script: {
      "attack.defend":        [{ result: { value: dodged } }],
      "attack.counterattack": [{ choice: "counter", result: { value: fired } }],
      "attack.damage":        [{ cancelled: true }],
    } });
    await runAttackFlow(deps, { attack: withCounter, diceRoll: null });
    expect(steps(asked)).toEqual(["attack.defend", "attack.counterattack", "attack.damage"]);
    expect(asked[1].audience).toEqual(["d1", "gm"]);
    expect(asked[1].payload.stepInput.attack).toBe(dodged);
    expect(types(emitted)).toEqual(["attack.rolled", "attack.defense", "attack.notice"]);
  });

  it("goes on to damage after Pass", async () => {
    const passed = { ...dodged, step9Passed: true };
    const { deps, asked } = makeDeps({ script: {
      "attack.defend":        [{ result: { value: dodged } }],
      "attack.counterattack": [{ choice: "pass", result: { value: passed } }],
      "attack.damage":        [{ cancelled: true }],
    } });
    await runAttackFlow(deps, { attack: withCounter, diceRoll: null });
    expect(steps(asked)).toEqual(["attack.defend", "attack.counterattack", "attack.damage"]);
    expect(asked[2].payload.stepInput.attack).toBe(passed);
  });

  it("asks again when the dialog was cancelled or the charm was not paid for", async () => {
    const passed = { ...dodged, step9Passed: true };
    const { deps, asked } = makeDeps({ script: {
      "attack.defend":        [{ result: { value: dodged } }],
      "attack.counterattack": [{ choice: "counter", result: { value: dodged } }, { choice: "pass", result: { value: passed } }],
      "attack.damage":        [{ cancelled: true }],
    } });
    await runAttackFlow(deps, { attack: withCounter, diceRoll: null });
    expect(steps(asked)).toEqual(["attack.defend", "attack.counterattack", "attack.counterattack", "attack.damage"]);
  });

  it("holds the defense result until Step 9 is answered, and a miss never asks", async () => {
    const { deps, emitted } = makeDeps({ script: {
      "attack.defend":        [{ result: { value: dodged } }],
      "attack.counterattack": [{ cancelled: true }],
    } });
    await runAttackFlow(deps, { attack: withCounter, diceRoll: null });
    expect(types(emitted)).toEqual(["attack.rolled", "attack.notice"]);
    expect(emitted[1].display.title).toBe("EX2E.LiveAttackCancelled");

    const missed = { ...withCounter, successes: 1, defense: { type: "dodge", dv: 3 } };
    const m = makeDeps({ script: { "attack.defend": [{ result: { value: missed } }] } });
    await runAttackFlow(m.deps, { attack: withCounter, diceRoll: null });
    expect(steps(m.asked)).toEqual(["attack.defend"]);
  });

  it("never asks a counterattack about a counterattack", async () => {
    const own = { ...withCounter, isCounterattack: true };
    const { deps, asked } = makeDeps({ script: {
      "attack.defend": [{ result: { value: { ...own, defense: { type: "dodge", dv: 3 } } } }],
      "attack.damage": [{ cancelled: true }],
    } });
    await runAttackFlow(deps, { attack: own, diceRoll: null });
    expect(steps(asked)).toEqual(["attack.defend", "attack.damage"]);
  });

  it("stops on a timed-out Step 9", async () => {
    const { deps, emitted } = makeDeps({ script: {
      "attack.defend":        [{ result: { value: dodged } }],
      "attack.counterattack": [{ choice: "counter", result: { timedOut: true } }],
    } });
    await runAttackFlow(deps, { attack: withCounter, diceRoll: null });
    expect(emitted.at(-1).display.title).toBe("EX2E.LiveStepTimedOut");
  });
});
