// tests/live/resist-builders.test.mjs
import { describe, it, expect } from "vitest";
import {
  RESIST_STEP, statusResistPromptFields, hazardResistPromptFields, statusResistResultFields, resistNoticeFields,
} from "../../module/live/builders.mjs";

const t = (key, data) => (data ? `${key}|${JSON.stringify(data)}` : key);
const AUD = ["owner", "gm"];

const status = {
  targetActorId: "t1", targetName: "Bob", attackerName: "Ana", charmName: "Venom Strike",
  status: "Poison", resistPool: "@sta + @resistance", resistDice: 4, onFail: "applyCrippling",
};
const hazard = {
  actorId: "a1", actorName: "Bob", hazardName: "Lava", damagePool: "5", traumaType: "lethal",
  traumaLine: "Lethal damage", difficulty: 3,
};

describe("RESIST_STEP", () => {
  it("has one key per resist card", () => {
    expect(RESIST_STEP).toEqual({ STATUS: "resist.status", HAZARD: "resist.hazard" });
    expect(Object.isFrozen(RESIST_STEP)).toBe(true);
  });
});

describe("statusResistPromptFields", () => {
  it("is a status-family prompt with Roll and Skip, sent to the given audience", () => {
    const f = statusResistPromptFields(status, { flowId: "f1", audience: AUD, t });
    expect(f).toMatchObject({ flowId: "f1", family: "status", type: "status.resist", audience: AUD });
    expect(f.prompt.step).toBe("resist.status");
    expect(f.prompt.choices).toEqual([
      { id: "roll", label: "EX2E.LiveResistRollChoice" },
      { id: "skip", label: "EX2E.LiveResistSkipChoice" },
    ]);
    expect(f.prompt.header).toBe('EX2E.LiveStatusResistHeader|{"attacker":"Ana","charm":"Venom Strike","target":"Bob","status":"Poison"}');
    expect(f.display.title).toBe('EX2E.LiveStatusResistTitle|{"target":"Bob","status":"Poison"}');
  });
  it("shows the stored dice count, or the formula for an old card without dice", () => {
    expect(statusResistPromptFields(status, { flowId: "f", audience: AUD, t }).display.lines)
      .toEqual(['EX2E.LiveResistPoolDice|{"dice":4}']);
    const old = statusResistPromptFields({ ...status, resistDice: undefined }, { flowId: "f", audience: AUD, t });
    expect(old.display.lines).toEqual(['EX2E.LiveResistPoolFormula|{"pool":"@sta + @resistance"}']);
    const zero = statusResistPromptFields({ ...status, resistDice: 0 }, { flowId: "f", audience: AUD, t });
    expect(zero.display.lines).toEqual(['EX2E.LiveResistPoolDice|{"dice":0}']);
  });
  it("carries what the step handler needs", () => {
    const f = statusResistPromptFields(status, { flowId: "f", audience: AUD, t });
    expect(f.payload.stepInput).toEqual({
      targetActorId: "t1", status: "Poison", onFail: "applyCrippling", resistPool: "@sta + @resistance", resistDice: 4,
    });
  });
});

describe("hazardResistPromptFields", () => {
  it("is a prompt with Roll and Skip naming the hazard and the difficulty", () => {
    const f = hazardResistPromptFields(hazard, { flowId: "f1", audience: AUD, t });
    expect(f).toMatchObject({ flowId: "f1", family: "system", type: "hazard.resist", audience: AUD });
    expect(f.prompt.step).toBe("resist.hazard");
    expect(f.prompt.header).toBe('EX2E.LiveHazardResistHeader|{"actor":"Bob","hazard":"Lava","difficulty":3}');
    expect(f.prompt.choices.map(c => c.id)).toEqual(["roll", "skip"]);
    expect(f.display.title).toBe("Lava");
    expect(f.display.lines).toEqual(['EX2E.LiveHazardResistLine|{"difficulty":3}', "Lethal damage"]);
  });
  it("carries what the step handler needs", () => {
    const f = hazardResistPromptFields(hazard, { flowId: "f", audience: AUD, t });
    expect(f.payload.stepInput).toEqual({
      actorId: "a1", hazardName: "Lava", damagePool: "5", traumaType: "lethal", difficulty: 3,
    });
  });
});

describe("statusResistResultFields", () => {
  it("is a resisted toast", () => {
    const f = statusResistResultFields({ targetName: "Bob", status: "Poison", resisted: true, autoFail: false, successes: 2 },
      { flowId: "f1", audience: AUD, t });
    expect(f).toMatchObject({ flowId: "f1", family: "status", type: "status.resistResult", audience: AUD });
    expect(f.display.title).toBe('EX2E.LiveStatusResisted|{"target":"Bob","status":"Poison"}');
    expect(f.display.lines).toEqual(['EX2E.LiveRollSuccesses|{"count":2}']);
    expect(f.payload).toEqual({ resisted: true, successes: 2 });
  });
  it("is a failed toast; an auto-fail shows the no-dice line instead of successes", () => {
    const failed = statusResistResultFields({ targetName: "Bob", status: "Poison", resisted: false, autoFail: false, successes: 0 },
      { flowId: "f", audience: AUD, t });
    expect(failed.display.title).toBe('EX2E.LiveStatusNotResisted|{"target":"Bob","status":"Poison"}');
    expect(failed.display.lines).toEqual(["EX2E.LiveRollFailure"]);
    const auto = statusResistResultFields({ targetName: "Bob", status: "Poison", resisted: false, autoFail: true, successes: 0 },
      { flowId: "f", audience: AUD, t });
    expect(auto.display.lines).toEqual(["EX2E.LiveResistNoDice"]);
  });
  it("uses the singular line for one success", () => {
    const f = statusResistResultFields({ targetName: "Bob", status: "Poison", resisted: true, successes: 1 }, { flowId: "f", audience: AUD, t });
    expect(f.display.lines).toEqual(["EX2E.LiveRollSuccessOne"]);
  });
});

describe("resistNoticeFields", () => {
  it("is a plain toast in the given family", () => {
    const f = resistNoticeFields("EX2E.LiveResistSkipped", { target: "Bob" }, { flowId: "f1", audience: AUD, t, family: "status" });
    expect(f).toMatchObject({ flowId: "f1", family: "status", type: "resist.notice", audience: AUD });
    expect(f.display.title).toBe('EX2E.LiveResistSkipped|{"target":"Bob"}');
    expect(f.display.lines).toEqual([]);
  });
  it("defaults to the system family and accepts no data", () => {
    const f = resistNoticeFields("EX2E.LiveStepTimedOut", undefined, { flowId: "f1", audience: AUD, t });
    expect(f.family).toBe("system");
    expect(f.display.title).toBe("EX2E.LiveStepTimedOut");
  });
});
