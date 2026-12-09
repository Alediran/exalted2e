// tests/live/post-soak-flow.test.mjs
// The defender's per-mote post-soak spend in the ephemeral flow: prompt builder and runAttackFlow.
import { describe, it, expect } from "vitest";
import { runAttackFlow } from "../../module/live/attack-flow.mjs";
import { postSoakPromptFields, ATTACK_STEP } from "../../module/live/builders.mjs";

const t = (key, data) => (data ? `${key}|${JSON.stringify(data)}` : key);
const offer = { rate: 2, damage: 6, periAvail: 3, persAvail: 4, available: 7, maxSpend: 6 };

function makeDeps({ script, postSoakOffer }) {
  const emitted = [], asked = [], queue = new Map();
  const live = {
    flows: { create(o) { return { id: "flow1", ...o }; }, update() {}, end() {} },
    emit: async f => { emitted.push(f); },
    ask: async f => {
      asked.push(f);
      const s = script[f.prompt.step].shift();
      queue.set(f.prompt.step, s);
      return { choice: s.choice ?? "x", answeredBy: "u1", cancelled: !!s.cancelled };
    },
    awaitResult: async (_id, step) => queue.get(step).result,
    runStepLocal: async () => null,
  };
  const deps = {
    live, t, selfId: "u1", showDice: async () => {},
    audiences: { all: ["u1", "gm"], attacker: ["u1", "gm"], defender: ["d1", "gm"] },
    autoApply: () => false, canWrite: () => false, postSoakOffer,
  };
  return { deps, emitted, asked };
}

const attack = {
  actorName: "Ana", weaponName: "Sword", targetName: "Bob", targetId: "t1", pool: 6, successes: 5,
  dice: [{ face: 10 }], targetDodgeDV: 3, targetParryDV: 4, weaponDamage: 4, strengthValue: 0, addStrength: false,
  targetSoak: 1, damageType: "lethal", overwhelming: 1, postSoakDamageDice: 0, minimumDamage: 0, rawDamageBonus: 0,
};
const dodged = { ...attack, defense: { type: "dodge", dv: 3 } };
const steps = asked => asked.map(a => a.prompt.step);
const types = emitted => emitted.map(e => e.type);

describe("postSoakPromptFields", () => {
  it("is a defender prompt with spend and pass", () => {
    const stepInput = { attack: dodged, targetId: "t1", inputs: { damagePool: 4 } };
    const f = postSoakPromptFields(dodged, offer, { flowId: "f1", audience: ["d1"], t, stepInput });
    expect(f).toMatchObject({ flowId: "f1", family: "attack", type: "attack.postSoak", audience: ["d1"] });
    expect(f.prompt.step).toBe(ATTACK_STEP.POST_SOAK);
    expect(f.prompt.step).toBe("attack.postSoak");
    expect(f.prompt.header).toBe('EX2E.LivePostSoakHeader|{"defender":"Bob","attacker":"Ana"}');
    expect(f.display.lines).toEqual(['EX2E.LivePostSoakLine|{"rate":2,"available":7,"damage":6}']);
    expect(f.prompt.choices).toEqual([
      { id: "spend", label: "EX2E.LivePostSoakSpend" },
      { id: "pass", label: "EX2E.LivePostSoakPass" },
    ]);
    expect(f.payload.stepInput).toBe(stepInput);
  });
});

describe("runAttackFlow: post-soak mote spend", () => {
  it("locks the flow, asks the defender, then rolls damage with the spent amount", async () => {
    const { deps, asked, emitted } = makeDeps({
      postSoakOffer: () => offer,
      script: {
        "attack.defend":   [{ result: { value: dodged } }],
        "attack.postSoak": [{ choice: "spend", result: { value: { spent: 3 } } }],
        "attack.damage":   [{ cancelled: true }],
      },
    });
    await runAttackFlow(deps, { attack, diceRoll: null });
    expect(steps(asked)).toEqual(["attack.defend", "attack.postSoak", "attack.damage"]);
    expect(asked[1].audience).toEqual(["d1", "gm"]);
    expect(asked[2].payload.stepInput.inputs.postSoakMotesSpent).toBe(3);
    // The lock comes before the defender is asked, so a Third Excellency undo cannot cause a second spend.
    const lock = types(emitted).indexOf("flow.lock");
    expect(lock).toBeGreaterThan(-1);
    expect(types(emitted).filter(x => x === "flow.lock")).toHaveLength(1);
    expect(emitted.findIndex(e => e.type === "attack.defense")).toBeLessThan(lock);
  });

  it("passes zero when the defender passes, and when the prompt is cancelled", async () => {
    for (const first of [{ choice: "pass", result: { value: { spent: 0 } } }, { cancelled: true }]) {
      const { deps, asked } = makeDeps({
        postSoakOffer: () => offer,
        script: {
          "attack.defend":   [{ result: { value: dodged } }],
          "attack.postSoak": [first],
          "attack.damage":   [{ cancelled: true }],
        },
      });
      await runAttackFlow(deps, { attack, diceRoll: null });
      expect(asked.at(-1).payload.stepInput.inputs.postSoakMotesSpent).toBe(0);
    }
  });

  it("does not ask when there is no offer or no offer function", async () => {
    for (const postSoakOffer of [() => null, undefined]) {
      const { deps, asked } = makeDeps({
        postSoakOffer,
        script: { "attack.defend": [{ result: { value: dodged } }], "attack.damage": [{ cancelled: true }] },
      });
      await runAttackFlow(deps, { attack, diceRoll: null });
      expect(steps(asked)).toEqual(["attack.defend", "attack.damage"]);
      expect(asked[1].payload.stepInput.inputs.postSoakMotesSpent).toBeUndefined();
    }
  });

  it("stops on a timed-out spend step", async () => {
    const { deps, emitted } = makeDeps({
      postSoakOffer: () => offer,
      script: { "attack.defend": [{ result: { value: dodged } }], "attack.postSoak": [{ choice: "spend", result: { timedOut: true } }] },
    });
    await runAttackFlow(deps, { attack, diceRoll: null });
    expect(emitted.at(-1).display.title).toBe("EX2E.LiveStepTimedOut");
  });

  it("gives the offer function the damage input", async () => {
    let seen;
    const { deps } = makeDeps({
      postSoakOffer: di => { seen = di; return null; },
      script: { "attack.defend": [{ result: { value: dodged } }], "attack.damage": [{ cancelled: true }] },
    });
    await runAttackFlow(deps, { attack, diceRoll: null });
    expect(seen.targetId).toBe("t1");
    expect(seen.inputs.damageType).toBe("lethal");
  });
});
