// tests/live/button-card-builders.test.mjs
import { describe, it, expect } from "vitest";
import {
  BTN_STEP, fluxPromptFields, fluxResultFields, gremlinPromptFields, flurryPromptFields, buttonNoticeFields, blasphemyPromptFields, exhaustionPromptFields,
} from "../../module/live/builders.mjs";

const t = (key, data) => (data ? `${key}|${JSON.stringify(data)}` : key);
const GM = ["gm1"];

const flux = {
  actorId: "a1", actorName: "Ana", tier: "burning", tierLabel: "Burning",
  intervalText: "Every 5 ticks", soakText: "Skips lethal soak", rangeText: "Range 2",
};
const flurry = {
  actorId: "a1", actorName: "Ana", dicePenalty: 2, dvPenalty: 2,
  attacks: [
    { index: 0, name: "Sword", weaponId: "w1", modeIndex: 0 },
    { index: 2, name: "Bow", weaponId: "w2", modeIndex: 1 },
  ],
};

describe("BTN_STEP", () => {
  it("has one key per button card", () => {
    expect(BTN_STEP).toEqual({ FLUX: "btn.flux", GREMLIN: "btn.gremlin", FLURRY: "btn.flurry", BLASPHEMY: "btn.blasphemy", EXHAUSTION: "btn.exhaustion" });
    expect(Object.isFrozen(BTN_STEP)).toBe(true);
  });
});

describe("fluxPromptFields", () => {
  it("is a status prompt with Apply and Skip, sent to the given audience", () => {
    const f = fluxPromptFields(flux, { flowId: "f1", audience: GM, t });
    expect(f).toMatchObject({ flowId: "f1", family: "status", type: "flux.apply", audience: GM });
    expect(f.prompt.step).toBe("btn.flux");
    expect(f.prompt.choices).toEqual([
      { id: "apply", label: "EX2E.DBFluxApply" },
      { id: "skip", label: "EX2E.LiveButtonSkipChoice" },
    ]);
    expect(f.prompt.header).toBe('EX2E.LiveFluxHeader|{"actor":"Ana","tier":"Burning"}');
    expect(f.display.title).toBe("Burning");
    expect(f.display.lines).toEqual(["Ana", "Every 5 ticks", "Skips lethal soak", "Range 2"]);
    expect(f.payload.stepInput).toEqual({ actorId: "a1", tier: "burning" });
  });
});

describe("fluxResultFields", () => {
  it("is a toast with the number of targets hit", () => {
    const f = fluxResultFields({ count: 2, actorName: "Ana" }, { flowId: "f1", audience: GM, t });
    expect(f).toMatchObject({ flowId: "f1", family: "status", type: "flux.result", audience: GM });
    expect(f.display.title).toBe('EX2E.LiveFluxApplied|{"actor":"Ana","count":2}');
    expect(f.payload).toEqual({ count: 2 });
    expect(f.prompt).toBeUndefined();
  });
});

describe("gremlinPromptFields", () => {
  it("is a system prompt with Convert and Skip", () => {
    const f = gremlinPromptFields({ actorId: "a1", actorName: "Ana" }, { flowId: "f1", audience: GM, t });
    expect(f).toMatchObject({ flowId: "f1", family: "system", type: "gremlin.convert", audience: GM });
    expect(f.prompt.step).toBe("btn.gremlin");
    expect(f.prompt.choices).toEqual([
      { id: "convert", label: "EX2E.GremlinConvertButton" },
      { id: "skip", label: "EX2E.LiveButtonSkipChoice" },
    ]);
    expect(f.display.title).toBe("EX2E.GremlinSyndromeAlertHeader");
    expect(f.display.lines).toEqual(['EX2E.GremlinSyndromeAlertBody|{"name":"Ana"}']);
    expect(f.payload.stepInput).toEqual({ actorId: "a1" });
  });
});

describe("flurryPromptFields", () => {
  it("offers one choice per remaining attack plus Done, keyed by action index", () => {
    const f = flurryPromptFields(flurry, { flowId: "f1", audience: ["owner", "gm1"], t });
    expect(f).toMatchObject({ family: "attack", type: "flurry.attack" });
    expect(f.prompt.step).toBe("btn.flurry");
    expect(f.prompt.choices).toEqual([
      { id: "0", label: 'EX2E.LiveFlurryAttackChoice|{"n":1,"name":"Sword"}' },
      { id: "2", label: 'EX2E.LiveFlurryAttackChoice|{"n":3,"name":"Bow"}' },
      { id: "done", label: "EX2E.LiveFlurryDoneChoice" },
    ]);
    expect(f.display.lines).toEqual(['EX2E.LiveFlurryPenalty|{"dice":2,"dv":2}']);
    expect(f.payload.stepInput).toEqual({
      actorId: "a1",
      attacks: [{ index: 0, weaponId: "w1", modeIndex: 0 }, { index: 2, weaponId: "w2", modeIndex: 1 }],
    });
  });
});

describe("buttonNoticeFields", () => {
  it("is a plain toast in the given family", () => {
    const f = buttonNoticeFields("EX2E.X", { a: 1 }, { flowId: "f", audience: GM, t, family: "status", icon: "i" });
    expect(f).toMatchObject({ flowId: "f", family: "status", type: "button.notice", audience: GM });
    expect(f.display).toEqual({ title: 'EX2E.X|{"a":1}', lines: [], icon: "i" });
    expect(buttonNoticeFields("EX2E.Y", null, { flowId: "f", audience: GM, t, family: "system", icon: "i" }).display.title).toBe("EX2E.Y");
  });
});

describe('blasphemyPromptFields', () => {
  const data = { infernalId: 'i1', infernalName: 'Ana', essence: 3, difficulty: 7, charmName: 'Dark Gift', charmImg: 'x.png', sceneName: 'Gate' };
  it('is a GM prompt with Roll Sensing and Skip, carrying the infernal and difficulty', () => {
    const f = blasphemyPromptFields(data, { flowId: 'f1', audience: GM, t });
    expect(f).toMatchObject({ flowId: 'f1', family: 'system', type: 'blasphemy.alert', audience: GM });
    expect(f.prompt.step).toBe('btn.blasphemy');
    expect(f.prompt.choices).toEqual([
      { id: 'roll', label: 'EX2E.BlasphemyRollSensing' },
      { id: 'skip', label: 'EX2E.LiveButtonSkipChoice' },
    ]);
    expect(f.payload.stepInput).toEqual({ infernalId: 'i1', essence: 3 });
    expect(f.display.title).toBe('EX2E.BlasphemyAlertHeader');
    expect(f.prompt.header).toBe('EX2E.LiveBlasphemyHeader|{"infernal":"Ana","charm":"Dark Gift"}');
    expect(f.display.lines).toEqual([
      'EX2E.LiveBlasphemyLine|{"infernal":"Ana","charm":"Dark Gift"}',
      'EX2E.LiveBlasphemyScene|{"scene":"Gate"}',
      'EX2E.LiveBlasphemyDifficulty|{"difficulty":7}',
    ]);
  });
  it('omits the scene line when there is no scene', () => {
    const f = blasphemyPromptFields({ ...data, sceneName: '' }, { flowId: 'f1', audience: GM, t });
    expect(f.display.lines).toHaveLength(2);
  });
});

describe('exhaustionPromptFields', () => {
  const data = { actorId: 'u1', actorName: 'Legion', charged: false };
  it('asks the given audience: Roll Exhaustion or Skip, carrying the actor and charged flag', () => {
    const f = exhaustionPromptFields(data, { flowId: 'f1', audience: ['o1', 'gm1'], t });
    expect(f).toMatchObject({ flowId: 'f1', family: 'attack', type: 'exhaustion.roll', audience: ['o1', 'gm1'] });
    expect(f.prompt.step).toBe('btn.exhaustion');
    expect(f.prompt.choices).toEqual([
      { id: 'roll', label: 'EX2E.RollExhaustion' },
      { id: 'skip', label: 'EX2E.LiveButtonSkipChoice' },
    ]);
    expect(f.payload.stepInput).toEqual({ actorId: 'u1', charged: false });
    expect(f.prompt.header).toBe('EX2E.LiveExhaustionHeader|{"unit":"Legion"}');
    expect(f.display.title).toBe('EX2E.RollExhaustion');
    expect(f.display.lines).toEqual(['EX2E.LiveExhaustionHeader|{"unit":"Legion"}']);
  });
  it('a charged unit says its difficulty is higher and passes charged on', () => {
    const f = exhaustionPromptFields({ ...data, charged: true }, { flowId: 'f1', audience: [], t });
    expect(f.payload.stepInput.charged).toBe(true);
    expect(f.display.lines).toContain('EX2E.LiveExhaustionCharged|{"unit":"Legion"}');
  });
});
