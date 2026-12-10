import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

// Deterministic roller: evaluate() pops the next success count.
const rollQueue = [];
const rollerCalls = [];
const toMessage = vi.fn().mockResolvedValue(null);
vi.mock("../../module/rolls/exalted-roll.mjs", () => ({
  ExaltedRoll: class {
    constructor(opts) { this.opts = opts; rollerCalls.push(opts); }
    async evaluate() { return { successes: rollQueue.shift() ?? 0, toMessage, present: toMessage }; }
  },
}));

const { afflictTargets, advanceAffliction, treatAffliction, removeAffliction } =
  await import("../../module/combat/affliction.mjs");

const renderTemplate = () => foundry.applications.handlebars.renderTemplate;

function makeActor({ name = "Victim", sta = 2, res = 1, int = 3, med = 2, aff = null, effectId = "ae1" } = {}) {
  const ae = aff ? {
    flags: { exalted2e: { affliction: aff } },
    delete: vi.fn().mockResolvedValue(),
    update: vi.fn().mockResolvedValue(),
  } : undefined;
  return {
    name,
    system: {
      attributes: { stamina: { value: sta }, intelligence: { value: int } },
      abilities:  { resistance: { value: res }, medicine: { value: med } },
    },
    effects: { get: id => (id === effectId ? ae : undefined) },
    applyDamage: vi.fn().mockResolvedValue(),
    createEmbeddedDocuments: vi.fn().mockResolvedValue([]),
    ae,
  };
}

/** Last card payload handed to the affliction-card template. */
const lastCard = () => renderTemplate().mock.calls.at(-1);

beforeEach(() => {
  rollQueue.length = 0;
  rollerCalls.length = 0;
  toMessage.mockClear();
  renderTemplate().mockClear();
  ChatMessage.create.mockClear();
  ChatMessage.getSpeaker.mockClear();
  vi.stubGlobal("canvas", { tokens: { controlled: [] } });
});
afterEach(() => vi.unstubAllGlobals());

describe("afflictTargets", () => {
  const poison = { type: "poison", name: "Nightshade", img: "p.png",
    system: { damage: "3", damageType: "lethal", interval: "round", duration: "5", vector: "ingested" } };
  const disease = { type: "disease", name: "Grey Fever",
    system: { morbidity: 2, trauma: "Weakness", duration: "week", vector: "airborne" } };

  it("stamps a poison affliction AE on every target and posts one card naming them", async () => {
    const a = makeActor({ name: "A" }), b = makeActor({ name: "B" });
    await afflictTargets(poison, [a, null, b], { intervals: 4 });
    const [data] = a.createEmbeddedDocuments.mock.calls[0].slice(1);
    expect(a.createEmbeddedDocuments.mock.calls[0][0]).toBe("ActiveEffect");
    expect(data[0]).toMatchObject({ name: "Nightshade", img: "p.png", transfer: false, statuses: ["poison"] });
    expect(data[0].flags.exalted2e.affliction).toEqual({
      kind: "poison", name: "Nightshade", damage: "3", damageType: "lethal",
      interval: "round", duration: "5", vector: "ingested", remainingIntervals: 4,
    });
    expect(b.createEmbeddedDocuments).toHaveBeenCalledTimes(1);
    expect(renderTemplate()).toHaveBeenCalledTimes(1);
    const [tpl, ctx] = lastCard();
    expect(tpl).toBe("systems/exalted2e/templates/chat/affliction-card.hbs");
    expect(ctx.actorName).toBe("A");
    expect(ctx.title).toContain("EX2E.AfflictedTitle");
    expect(ctx.lines[0]).toContain("A, B");
    expect(ChatMessage.create).toHaveBeenCalledTimes(1);
  });

  it("clamps poison intervals to at least 1 (bad input)", async () => {
    const a = makeActor();
    await afflictTargets(poison, [a], { intervals: "junk" });
    expect(a.createEmbeddedDocuments.mock.calls[0][1][0].flags.exalted2e.affliction.remainingIntervals).toBe(1);
    await afflictTargets(poison, [a]);
    expect(a.createEmbeddedDocuments.mock.calls[1][1][0].flags.exalted2e.affliction.remainingIntervals).toBe(1);
  });

  it("stamps a disease affliction with morbidity/trauma and the default icon", async () => {
    const a = makeActor();
    await afflictTargets(disease, [a]);
    const ae = a.createEmbeddedDocuments.mock.calls[0][1][0];
    expect(ae.statuses).toEqual(["disease"]);
    expect(ae.img).toBe("icons/svg/poison.svg");
    expect(ae.flags.exalted2e.affliction).toEqual({
      kind: "disease", name: "Grey Fever", morbidity: 2, trauma: "Weakness",
      duration: "week", vector: "airborne",
    });
  });

  it("does nothing and posts no card with no targets", async () => {
    await afflictTargets(poison, [null, undefined]);
    await afflictTargets(poison, undefined);
    expect(renderTemplate()).not.toHaveBeenCalled();
    expect(ChatMessage.create).not.toHaveBeenCalled();
  });
});

describe("advanceAffliction: poison", () => {
  const poison = (over = {}) => ({ kind: "poison", name: "Nightshade", damage: "4", damageType: "lethal", remainingIntervals: 3, ...over });

  it("ignores a missing effect or one without affliction data", async () => {
    const a = makeActor({ aff: poison() });
    await advanceAffliction(a, "nope");
    await advanceAffliction(makeActor(), "ae1");
    expect(rollerCalls).toHaveLength(0);
    expect(ChatMessage.create).not.toHaveBeenCalled();
  });

  it("rolls Stamina + Resistance, deals damage net of successes and decrements the intervals", async () => {
    const a = makeActor({ sta: 3, res: 2, aff: poison() });
    rollQueue.push(1);
    await advanceAffliction(a, "ae1");
    expect(rollerCalls[0]).toMatchObject({ pool: 5, actorName: "Victim", flavor: "EX2E.PoisonResistFlavor" });
    expect(toMessage).toHaveBeenCalledTimes(1);
    expect(a.applyDamage).toHaveBeenCalledWith(3, "lethal");
    expect(a.ae.update).toHaveBeenCalledWith({ "flags.exalted2e.affliction.remainingIntervals": 2 });
    expect(a.ae.delete).not.toHaveBeenCalled();
    const [, ctx] = lastCard();
    expect(ctx.title).toContain("EX2E.AfflictionTitle");
    expect(ctx.lines[0]).toContain("EX2E.PoisonTickDamage");
    expect(ctx.lines[1]).toContain("EX2E.PoisonIntervalsLeft");
    expect(ctx.lines[1]).toContain('"left":2');
  });

  it("deals no damage when successes cancel it", async () => {
    const a = makeActor({ aff: poison({ damage: "2" }) });
    rollQueue.push(5);
    await advanceAffliction(a, "ae1");
    expect(a.applyDamage).not.toHaveBeenCalled();
  });

  it("deletes the effect and reports expiry on the last interval", async () => {
    const a = makeActor({ aff: poison({ remainingIntervals: 1 }) });
    rollQueue.push(0);
    await advanceAffliction(a, "ae1");
    expect(a.ae.delete).toHaveBeenCalledTimes(1);
    expect(a.ae.update).not.toHaveBeenCalled();
    expect(lastCard()[1].lines[1]).toBe("EX2E.PoisonExpired");
  });

  it("defaults a missing remainingIntervals to 1 (expires at once)", async () => {
    const a = makeActor({ aff: poison({ remainingIntervals: undefined }) });
    await advanceAffliction(a, "ae1");
    expect(a.ae.delete).toHaveBeenCalled();
  });

  it("uses a minimum pool of 1 when Stamina + Resistance is 0", async () => {
    const a = makeActor({ sta: 0, res: 0, aff: poison() });
    await advanceAffliction(a, "ae1");
    expect(rollerCalls[0].pool).toBe(1);
  });

  it("rolls dice-notation damage when the text has no leading number", async () => {
    const rollSpy = vi.fn();
    vi.stubGlobal("Roll", class {
      constructor(f) { rollSpy(f); }
      async evaluate() { return { total: 6 }; }
    });
    const a = makeActor({ aff: poison({ damage: "(1d6)+2" }) });
    rollQueue.push(2);
    await advanceAffliction(a, "ae1");
    expect(rollSpy).toHaveBeenCalledWith("(1d6)+2");
    expect(a.applyDamage).toHaveBeenCalledWith(4, "lethal");
  });

  it("does not roll for non-dice, non-numeric damage text", async () => {
    const rollSpy = vi.fn();
    vi.stubGlobal("Roll", class { constructor(f) { rollSpy(f); } async evaluate() { return { total: 9 }; } });
    const a = makeActor({ aff: poison({ damage: "varies" }) });
    await advanceAffliction(a, "ae1");
    expect(rollSpy).not.toHaveBeenCalled();
    expect(a.applyDamage).not.toHaveBeenCalled();
  });
});

describe("advanceAffliction: disease", () => {
  const disease = (over = {}) => ({ kind: "disease", name: "Grey Fever", morbidity: 3, trauma: "Weakness", ...over });

  it("cures the disease when successes meet its morbidity", async () => {
    const a = makeActor({ aff: disease() });
    rollQueue.push(3);
    await advanceAffliction(a, "ae1");
    expect(rollerCalls[0].flavor).toBe("EX2E.DiseaseResistFlavor");
    expect(a.ae.delete).toHaveBeenCalledTimes(1);
    expect(lastCard()[1].lines).toEqual(["EX2E.DiseaseResisted"]);
  });

  it("persists on a failed roll and lists the trauma", async () => {
    const a = makeActor({ aff: disease() });
    rollQueue.push(2);
    await advanceAffliction(a, "ae1");
    expect(a.ae.delete).not.toHaveBeenCalled();
    const lines = lastCard()[1].lines;
    expect(lines[0]).toBe("EX2E.DiseasePersists");
    expect(lines[1]).toContain("EX2E.AfflictionTrauma");
    expect(lines[1]).toContain("Weakness");
  });

  it("persists without a trauma line when none is set", async () => {
    const a = makeActor({ aff: disease({ trauma: "" }) });
    await advanceAffliction(a, "ae1");
    expect(lastCard()[1].lines).toEqual(["EX2E.DiseasePersists"]);
  });

  it("treats a missing morbidity as 0, so any roll shakes it off", async () => {
    const a = makeActor({ aff: disease({ morbidity: undefined }) });
    await advanceAffliction(a, "ae1");
    expect(a.ae.delete).toHaveBeenCalled();
  });
});

describe("treatAffliction", () => {
  it("ignores a missing effect", async () => {
    await treatAffliction(makeActor(), "ae1");
    expect(rollerCalls).toHaveLength(0);
  });

  it("uses Intelligence + Medicine of the victim and cures a disease at morbidity", async () => {
    const a = makeActor({ int: 3, med: 2, aff: { kind: "disease", name: "Fever", morbidity: 2 } });
    rollQueue.push(2);
    await treatAffliction(a, "ae1");
    expect(rollerCalls[0]).toMatchObject({ pool: 5, actorName: "Victim", flavor: "EX2E.TreatFlavor" });
    expect(a.ae.delete).toHaveBeenCalledTimes(1);
    expect(lastCard()[1].lines).toEqual(["EX2E.TreatSuccess"]);
    expect(lastCard()[1].title).toContain("EX2E.TreatTitle");
  });

  it("keeps the affliction when the treatment fails", async () => {
    const a = makeActor({ aff: { kind: "disease", name: "Fever", morbidity: 4 } });
    rollQueue.push(1);
    await treatAffliction(a, "ae1");
    expect(a.ae.delete).not.toHaveBeenCalled();
    expect(lastCard()[1].lines).toEqual(["EX2E.TreatFail"]);
  });

  it("uses the poison damage as the difficulty", async () => {
    const a = makeActor({ aff: { kind: "poison", name: "Nightshade", damage: "3 lethal" } });
    rollQueue.push(3);
    await treatAffliction(a, "ae1");
    expect(a.ae.delete).toHaveBeenCalled();
  });

  it("uses the first controlled token's actor as the healer", async () => {
    const healer = makeActor({ name: "Doc", int: 4, med: 4 });
    vi.stubGlobal("canvas", { tokens: { controlled: [{ actor: healer }] } });
    const a = makeActor({ aff: { kind: "poison", name: "Nightshade", damage: "1" } });
    rollQueue.push(1);
    await treatAffliction(a, "ae1");
    expect(rollerCalls[0]).toMatchObject({ pool: 8, actorName: "Doc" });
    expect(ChatMessage.getSpeaker).toHaveBeenCalledWith({ actor: healer });
    // the card is still posted for the victim
    expect(lastCard()[1].actorName).toBe("Victim");
  });

  it("falls back to the victim when canvas has no tokens, and clamps the pool to 1", async () => {
    vi.stubGlobal("canvas", {});
    const a = makeActor({ int: 0, med: 0, aff: { kind: "poison", name: "N", damage: "0" } });
    await treatAffliction(a, "ae1");
    expect(rollerCalls[0].pool).toBe(1);
    // difficulty 0 -> automatic success
    expect(a.ae.delete).toHaveBeenCalled();
  });
});

describe("removeAffliction", () => {
  it("deletes the effect when it exists and is a no-op otherwise", async () => {
    const a = makeActor({ aff: { kind: "poison", name: "N" } });
    await removeAffliction(a, "ae1");
    expect(a.ae.delete).toHaveBeenCalledTimes(1);
    await expect(removeAffliction(a, "missing")).resolves.toBeUndefined();
  });
});
