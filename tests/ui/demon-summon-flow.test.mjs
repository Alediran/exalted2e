import { vi, describe, it, expect, beforeEach } from "vitest";

let nextRoll = { successes: 0, botch: false };
const rollPools = [];
vi.mock("../../module/rolls/exalted-roll.mjs", () => ({
  ExaltedRoll: class {
    constructor(opts) { rollPools.push(opts.pool); }
    async evaluate() { return { ...nextRoll }; }
  },
}));

const { demonSummonFlow } = await import("../../module/ui/demon-summon-flow.mjs");

const actor = (cha = 3, occult = 2) => ({ name: "Sorcerer", system: { attributes: { charisma: { value: cha } }, abilities: { occult: { value: occult } } } });
const prompt = () => foundry.applications.api.DialogV2.prompt;
const ctx = () => foundry.applications.handlebars.renderTemplate.mock.calls.at(-1)[1];

beforeEach(() => {
  rollPools.length = 0;
  nextRoll = { successes: 0, botch: false };
  prompt().mockReset();
  foundry.applications.handlebars.renderTemplate.mockClear();
  ChatMessage.create.mockClear();
});

describe("demonSummonFlow", () => {
  it("does nothing without an actor or when the dialog is cancelled", async () => {
    await demonSummonFlow(null, {});
    prompt().mockResolvedValueOnce(null);
    await demonSummonFlow(actor(), {});
    expect(ChatMessage.create).not.toHaveBeenCalled();
    expect(rollPools).toEqual([]);
  });

  it("pool is Cha + Occult + bonus; circle 2 difficulty 5; net 0 binds for a week", async () => {
    prompt().mockResolvedValueOnce({ demonName: "Vorax", circle: 2, bonusDice: 3 });
    nextRoll = { successes: 5 };
    await demonSummonFlow(actor(), { name: "Summon Demon" });
    expect(rollPools).toEqual([8]);
    expect(ctx()).toMatchObject({ pool: 8, difficulty: 5, successes: 5, outcome: "bound", bound: true, botched: false, demonName: "Vorax", spellName: "Summon Demon", actorName: "Sorcerer" });
    expect(ctx().outcomeText).toContain("EX2E.DemonSummonResultBound");
    expect(ctx().circleLabel).toBe("EX2E.DemonSummonCircle2");
    expect(ChatMessage.create).toHaveBeenCalledTimes(1);
  });

  it("circle 1 -> difficulty 3, circle 3 -> difficulty 7", async () => {
    prompt().mockResolvedValueOnce({ demonName: "A", circle: 1, bonusDice: 0 });
    await demonSummonFlow(actor(), null);
    expect(ctx().difficulty).toBe(3);
    expect(ctx().spellName).toBe("");
    prompt().mockResolvedValueOnce({ demonName: "A", circle: 3, bonusDice: 0 });
    await demonSummonFlow(actor(), null);
    expect(ctx().difficulty).toBe(7);
  });

  it("failure reports failed text; botch reports botched text", async () => {
    prompt().mockResolvedValueOnce({ demonName: "B", circle: 1, bonusDice: 0 });
    nextRoll = { successes: 1 };
    await demonSummonFlow(actor(), {});
    expect(ctx()).toMatchObject({ outcome: "failed", bound: false, botched: false });
    expect(ctx().outcomeText).toContain("EX2E.DemonSummonResultFailed");

    prompt().mockResolvedValueOnce({ demonName: "B", circle: 1, bonusDice: 0 });
    nextRoll = { successes: 0, botch: true };
    await demonSummonFlow(actor(), {});
    expect(ctx()).toMatchObject({ outcome: "botched", botched: true });
    expect(ctx().outcomeText).toContain("EX2E.DemonSummonResultBotched");
  });

  it("pool is at least 1 and tolerates missing attribute/ability data", async () => {
    prompt().mockResolvedValueOnce({ demonName: "C", circle: 1, bonusDice: 0 });
    await demonSummonFlow({ name: "Blank", system: {} }, {});
    expect(rollPools).toEqual([1]);
  });
});

describe("setup dialog", () => {
  async function runCallback(elements) {
    let cfg;
    prompt().mockImplementationOnce(async (c) => { cfg = c; return null; });
    await demonSummonFlow(actor(), {});
    return cfg.ok.callback({}, { form: { elements } });
  }
  it("builds a form with circle options and returns trimmed values", async () => {
    let cfg;
    prompt().mockImplementationOnce(async (c) => { cfg = c; return null; });
    await demonSummonFlow(actor(), {});
    expect(cfg.content).toContain('name="demonName"');
    expect(cfg.content).toContain("EX2E.DemonSummonCircle3");
    expect(cfg.window.title).toBe("EX2E.DemonSummonSetupTitle");
    expect(cfg.ok.label).toBe("EX2E.Confirm");
    const out = cfg.ok.callback({}, { form: { elements: { demonName: { value: "  Vorax " }, circle: { value: "3" }, bonusDice: { value: "4" } } } });
    expect(out).toEqual({ demonName: "Vorax", circle: 3, bonusDice: 4 });
  });
  it("returns null for a blank name and defaults bad numbers", async () => {
    expect(await runCallback({ demonName: { value: "   " } })).toBeNull();
    expect(await runCallback({})).toBeNull();
    expect(await runCallback({ demonName: { value: "X" }, circle: { value: "zz" }, bonusDice: { value: "" } })).toEqual({ demonName: "X", circle: 1, bonusDice: 0 });
  });
});
