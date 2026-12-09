// tests/live/attack-flow-retry-cap.test.mjs
// Steps 4, 5 and 9 ask again when the answer changed nothing (payment failed). After 3 in a row the step is skipped.
import { describe, it, expect } from "vitest";
import { runAttackFlow } from "../../module/live/attack-flow.mjs";

const t = (key, data) => (data ? `${key}|${JSON.stringify(data)}` : key);

function makeDeps(script) {
  const emitted = [], asked = [];
  const results = new Map();
  const live = {
    flows: { create: o => ({ id: "flow1", ...o }), update() {}, end() {} },
    emit: async f => { emitted.push(f); },
    ask: async f => {
      asked.push(f);
      const s = script[f.prompt.step].shift();
      if (!s) throw new Error("script exhausted: " + f.prompt.step);
      results.set(f.prompt.step, s);
      return { choice: s.choice ?? "x", answeredBy: "u1", cancelled: !!s.cancelled };
    },
    // Like the transport: the value crosses a socket, so it is a copy, never the same object.
    awaitResult: async (_f, step) => {
      const r = results.get(step).result;
      return r?.value ? { value: JSON.parse(JSON.stringify(r.value)) } : r;
    },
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
const steps = asked => asked.map(a => a.prompt.step);
const count = (asked, s) => steps(asked).filter(x => x === s).length;
const capNotices = emitted => emitted.filter(e => e.display?.title === "EX2E.LiveThirdRetryCap");
const same = r => ({ choice: "reroll", result: { value: r } });
const dodge = a => ({ ...a, defense: { type: "dodge", dv: 3 } });

describe("Step 4 retry cap", () => {
  const a4 = { ...attack, attackerHasThirdExc: true, attackerExcKey: "melee" };
  it("treats the step as passed after 3 unchanged answers and posts a notice", async () => {
    const { deps, asked, emitted } = makeDeps({
      "attack.thirdAttacker": [same(a4), same(a4), same(a4)],
      "attack.defend":        [{ result: { value: dodge({ ...a4, step4Passed: true }) } }],
      "attack.damage":        [{ cancelled: true }],
    });
    await runAttackFlow(deps, { attack: a4, diceRoll: null });
    expect(count(asked, "attack.thirdAttacker")).toBe(3);
    expect(asked.find(a => a.prompt.step === "attack.defend").payload.stepInput.attack.step4Passed).toBe(true);
    expect(capNotices(emitted)).toHaveLength(1);
  });
  it("a null answer counts too", async () => {
    const { deps, asked, emitted } = makeDeps({
      "attack.thirdAttacker": [{ choice: "reroll", result: { value: null } }, { choice: "reroll", result: { value: null } }, { choice: "reroll", result: { value: null } }],
      "attack.defend":        [{ result: { value: dodge(a4) } }],
      "attack.damage":        [{ cancelled: true }],
    });
    await runAttackFlow(deps, { attack: a4, diceRoll: null });
    expect(count(asked, "attack.thirdAttacker")).toBe(3);
    expect(capNotices(emitted)).toHaveLength(1);
  });
  it("two unchanged answers then a real answer: no cap, no notice", async () => {
    const passed = { ...a4, step4Passed: true };
    const { deps, asked, emitted } = makeDeps({
      "attack.thirdAttacker": [same(a4), same(a4), { choice: "pass", result: { value: passed } }],
      "attack.defend":        [{ result: { value: dodge(passed) } }],
      "attack.damage":        [{ cancelled: true }],
    });
    await runAttackFlow(deps, { attack: a4, diceRoll: null });
    expect(count(asked, "attack.thirdAttacker")).toBe(3);
    expect(capNotices(emitted)).toHaveLength(0);
  });
  it("progress resets the counter", async () => {
    const rerolled = { ...a4, successes: 7, thirdExcUsedByAttacker: true };
    const { deps, asked, emitted } = makeDeps({
      "attack.thirdAttacker": [same(a4), same(a4), { choice: "reroll", result: { value: rerolled } }],
      "attack.defend":        [{ result: { value: dodge(rerolled) } }],
      "attack.damage":        [{ cancelled: true }],
    });
    await runAttackFlow(deps, { attack: a4, diceRoll: null });
    expect(capNotices(emitted)).toHaveLength(0);
    expect(count(asked, "attack.thirdAttacker")).toBe(3);
  });
});

describe("Step 5 retry cap", () => {
  const a5 = { ...attack, defenderHasThirdExc: true, defenderExcKey: "dodge" };
  it("treats the step as passed after 3 unchanged answers", async () => {
    const d = dodge(a5);
    const { deps, asked, emitted } = makeDeps({
      "attack.defend":        [{ result: { value: d } }],
      "attack.thirdDefender": [{ choice: "bump", result: { value: d } }, { choice: "bump", result: { value: d } }, { choice: "bump", result: { value: d } }],
      "attack.damage":        [{ cancelled: true }],
    });
    await runAttackFlow(deps, { attack: a5, diceRoll: null });
    expect(count(asked, "attack.thirdDefender")).toBe(3);
    expect(asked.find(a => a.prompt.step === "attack.damage").payload.stepInput.attack.step5Passed).toBe(true);
    expect(capNotices(emitted)).toHaveLength(1);
  });
});

describe("Step 9 retry cap", () => {
  const a9 = { ...attack, defenderHasCounterattack: true };
  it("treats the step as passed after 3 unchanged answers", async () => {
    const d = dodge(a9);
    const c = { choice: "counter", result: { value: d } };
    const { deps, asked, emitted } = makeDeps({
      "attack.defend":        [{ result: { value: d } }],
      "attack.counterattack": [c, { ...c }, { ...c }],
      "attack.damage":        [{ cancelled: true }],
    });
    await runAttackFlow(deps, { attack: a9, diceRoll: null });
    expect(count(asked, "attack.counterattack")).toBe(3);
    expect(asked.find(a => a.prompt.step === "attack.damage").payload.stepInput.attack.step9Passed).toBe(true);
    expect(capNotices(emitted)).toHaveLength(1);
  });
});
