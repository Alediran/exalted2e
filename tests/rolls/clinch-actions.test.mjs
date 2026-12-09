import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

const rollPool = vi.fn();
vi.mock("../../module/rolls/exalted-roll.mjs", () => ({ ExaltedRoll: { rollPool: (...a) => rollPool(...a) } }));

const { rollClinchControl, stampClinchState, applyClinchSubAction, releaseClinch } =
  await import("../../module/rolls/clinch.mjs");

const origActors = game.actors;
const origCombats = game.combats;

const render = () => foundry.applications.handlebars.renderTemplate;

function makeActor(name, str = 3, ma = 2, over = {}) {
  return {
    id: name.toLowerCase(), name,
    system: { attributes: { strength: { value: str } }, abilities: { martialArts: { value: ma } } },
    applyDamage: vi.fn().mockResolvedValue(),
    toggleStatusEffect: vi.fn().mockResolvedValue(),
    ...over,
  };
}

function makeCombatant(id, actor, { initiative = 10, flags = {}, live = true } = {}) {
  const c = {
    id, actor, initiative, flags: { exalted2e: flags },
    setFlag: vi.fn().mockResolvedValue(),
    unsetFlag: vi.fn().mockResolvedValue(),
    update: vi.fn().mockResolvedValue(),
    parent: { id: "combat1" },
    collection: { has: () => live },
  };
  return c;
}

beforeEach(() => {
  vi.clearAllMocks();
  rollPool.mockReset();
  game.combats = { has: id => id === "combat1" };
  game.actors = { has: id => ["hero", "foe"].includes(id) };
});
afterEach(() => { game.actors = origActors; game.combats = origCombats; });

describe("rollClinchControl", () => {
  it("rolls Str+MA for each party and reports the winner and margin", async () => {
    rollPool.mockResolvedValueOnce({ successes: 5 }).mockResolvedValueOnce({ successes: 2 });
    const a = makeActor("Hero", 3, 4), d = makeActor("Foe", 2, 1);
    const result = await rollClinchControl(a, d);
    expect(rollPool).toHaveBeenNthCalledWith(1, a, { pool: 7, flavor: "EX2E.ClinchControlRoll", category: "physical" });
    expect(rollPool).toHaveBeenNthCalledWith(2, d, { pool: 3, flavor: "EX2E.ClinchControlRoll", category: "physical" });
    expect(result).toEqual({ attackerSuccesses: 5, defenderSuccesses: 2, controlMargin: 3, attackerWins: true });
    const [tpl, data] = render().mock.calls.at(-1);
    expect(tpl).toBe("systems/exalted2e/templates/chat/clinch-established.hbs");
    expect(data).toMatchObject({ established: true, controllerName: "Hero", heldName: "Foe", controlMargin: 3 });
    expect(ChatMessage.create).toHaveBeenCalledTimes(1);
  });

  it("a defender win means no clinch and zero margin", async () => {
    rollPool.mockResolvedValueOnce({ successes: 1 }).mockResolvedValueOnce({ successes: 4 });
    const result = await rollClinchControl(makeActor("Hero"), makeActor("Foe"));
    expect(result).toMatchObject({ attackerWins: false, controlMargin: 0 });
  });

  it("treats missing attribute and ability values as zero", async () => {
    rollPool.mockResolvedValue({ successes: 0 });
    const blank = { id: "x", name: "Blank", system: {} };
    await rollClinchControl(blank, blank);
    expect(rollPool.mock.calls[0][1].pool).toBe(0);
  });
});

describe("stampClinchState", () => {
  it("flags both combatants, freezes the held initiative and restrains the held actor", async () => {
    const hero = makeCombatant("c1", makeActor("Hero"), { initiative: 12 });
    const held = makeCombatant("c2", makeActor("Foe"));
    await stampClinchState({}, hero, held, 2);
    expect(hero.setFlag).toHaveBeenCalledWith("exalted2e", "clinch", { role: "controller", heldCombatantId: "c2", controlMargin: 2 });
    expect(held.setFlag).toHaveBeenCalledWith("exalted2e", "clinch", { role: "held", controllerCombatantId: "c1" });
    expect(held.update).toHaveBeenCalledWith({ initiative: 15 });
    expect(held.actor.toggleStatusEffect).toHaveBeenCalledWith("restrain", { active: true });
  });

  it("defaults a missing initiative to 0 and tolerates a held combatant without an actor", async () => {
    const hero = makeCombatant("c1", makeActor("Hero"), { initiative: undefined });
    hero.initiative = null;
    const held = makeCombatant("c2", null);
    await stampClinchState({}, hero, held, 0);
    expect(held.update).toHaveBeenCalledWith({ initiative: 3 });
  });
});

describe("applyClinchSubAction", () => {
  function setup({ role = "controller", heldActor = makeActor("Foe"), str = 4 } = {}) {
    const hero = makeCombatant("c1", makeActor("Hero", str), { initiative: 10, flags: { clinch: { role, heldCombatantId: "c2" } } });
    const held = makeCombatant("c2", heldActor);
    const combat = { combatants: { get: id => (id === "c2" ? held : undefined) } };
    return { hero, held, combat };
  }
  const pending = (hero) => hero.setFlag.mock.calls.find(c => c[1] === "pendingAction")[2];

  it("does nothing unless the combatant is the controller of a clinch", async () => {
    const none = setup();
    none.hero.flags = {};
    await applyClinchSubAction(none.combat, none.hero, "hold");
    const held = setup({ role: "held" });
    await applyClinchSubAction(held.combat, held.hero, "hold");
    const noActor = setup({ heldActor: null });
    await applyClinchSubAction(noActor.combat, noActor.hero, "hold");
    const unknown = setup();
    unknown.hero.flags.exalted2e.clinch.heldCombatantId = "zzz";
    await applyClinchSubAction(unknown.combat, unknown.hero, "hold");
    for (const s of [none, held, noActor, unknown]) {
      expect(s.hero.setFlag).not.toHaveBeenCalled();
      expect(ChatMessage.create).not.toHaveBeenCalled();
    }
  });

  it("hold keeps the grip and schedules a speed-3 action, freezing the held one tick behind", async () => {
    const { combat, hero, held } = setup();
    await applyClinchSubAction(combat, hero, "hold");
    expect(render().mock.calls.at(-1)[1]).toEqual({ subAction: "hold", controllerName: "Hero", heldName: "Foe" });
    expect(held.update).toHaveBeenCalledWith({ initiative: 14 });
    expect(pending(hero)).toEqual({ actionKey: "clinchHold", label: "EX2E.ClinchHold", speed: 3, dvPenalty: 0, dvEffectId: null, abortable: false });
    expect(held.actor.applyDamage).not.toHaveBeenCalled();
  });

  it("crush deals unsoakable bashing for Str+2 dice", async () => {
    const { combat, hero, held } = setup({ str: 4 });
    await applyClinchSubAction(combat, hero, "crush");
    expect(held.actor.applyDamage).toHaveBeenCalledWith(6, "bashing", { unsoakable: true });
    expect(render().mock.calls.at(-1)[1]).toMatchObject({ subAction: "crush", damage: 6 });
    expect(held.update).toHaveBeenCalledWith({ initiative: 14 });
    expect(pending(hero).actionKey).toBe("clinchCrush");
  });

  it("throw deals lethal damage, knocks the target prone and releases the clinch", async () => {
    const { combat, hero, held } = setup({ str: 2 });
    await applyClinchSubAction(combat, hero, "throw");
    expect(held.actor.applyDamage).toHaveBeenCalledWith(4, "lethal");
    expect(held.actor.toggleStatusEffect).toHaveBeenCalledWith("prone", { active: true });
    expect(held.actor.toggleStatusEffect).toHaveBeenCalledWith("restrain", { active: false });
    expect(render().mock.calls.at(-1)[1]).toMatchObject({ subAction: "throw", damage: 4, prone: true });
    expect(hero.unsetFlag).toHaveBeenCalledWith("exalted2e", "clinch");
    expect(held.unsetFlag).toHaveBeenCalledWith("exalted2e", "clinch");
    expect(pending(hero).actionKey).toBe("clinchThrow");
  });

  it("release lets go at speed 0", async () => {
    const { combat, hero, held } = setup();
    await applyClinchSubAction(combat, hero, "release");
    expect(render().mock.calls.at(-1)[1]).toEqual({ subAction: "release", controllerName: "Hero", heldName: "Foe" });
    expect(held.actor.toggleStatusEffect).toHaveBeenCalledWith("restrain", { active: false });
    expect(pending(hero)).toMatchObject({ actionKey: "clinchRelease", speed: 0 });
  });

  it("an unknown sub-action only evaluates the clinch", async () => {
    const { combat, hero } = setup();
    await applyClinchSubAction(combat, hero, "wave");
    expect(ChatMessage.create).not.toHaveBeenCalled();
    expect(hero.setFlag).not.toHaveBeenCalled();
  });

  it("missing controller strength gives a 2-dice crush", async () => {
    const { combat, hero, held } = setup();
    hero.actor.system.attributes = undefined;
    await applyClinchSubAction(combat, hero, "crush");
    expect(held.actor.applyDamage).toHaveBeenCalledWith(2, "bashing", { unsoakable: true });
  });
});

describe("applyClinchSubAction on a held actor the user does not own", () => {
  const origUser = game.user, origUsers = game.users, origSocket = game.socket;
  beforeEach(() => { game.user = { id: "u1", isGM: false }; game.users = { activeGM: { id: "gm1" } }; game.socket = { emit: vi.fn() }; });
  afterEach(() => { game.user = origUser; game.users = origUsers; game.socket = origSocket; });
  function foreign(str = 4) {
    const heldActor = makeActor("Foe", 3, 2, { isOwner: false });
    const hero = makeCombatant("c1", makeActor("Hero", str), { initiative: 10, flags: { clinch: { role: "controller", heldCombatantId: "c2" } } });
    const held = makeCombatant("c2", heldActor);
    held.canUserModify = vi.fn(() => false);
    return { hero, held, combat: { combatants: { get: id => (id === "c2" ? held : undefined) } } };
  }
  const emitted = () => game.socket.emit.mock.calls.map(c => c[1]);

  it("crush asks the GM for the damage and the initiative freeze", async () => {
    const { combat, hero, held } = foreign();
    await applyClinchSubAction(combat, hero, "crush");
    expect(held.actor.applyDamage).not.toHaveBeenCalled();
    expect(held.update).not.toHaveBeenCalled();
    expect(emitted()).toEqual([
      { action: "actorOp", op: "applyDamage", actorKey: "foe", args: { amount: 6, type: "bashing", unsoakable: true }, targetGmId: "gm1" },
      { action: "combatantOp", combatantId: "c2", op: "setInitiative", args: { value: 14 }, targetGmId: "gm1" },
    ]);
    expect(hero.setFlag).toHaveBeenCalledWith("exalted2e", "pendingAction", expect.objectContaining({ actionKey: "clinchCrush" }));
  });

  it("throw asks the GM for damage, prone and the release of the held side", async () => {
    const { combat, hero, held } = foreign();
    await applyClinchSubAction(combat, hero, "throw");
    expect(held.actor.applyDamage).not.toHaveBeenCalled();
    expect(held.actor.toggleStatusEffect).not.toHaveBeenCalled();
    expect(held.unsetFlag).not.toHaveBeenCalled();
    const e = emitted();
    expect(e).toContainEqual({ action: "actorOp", op: "applyDamage", actorKey: "foe", args: { amount: 6, type: "lethal", unsoakable: false }, targetGmId: "gm1" });
    expect(e).toContainEqual({ action: "actorOp", op: "toggleStatus", actorKey: "foe", args: { status: "prone", active: true }, targetGmId: "gm1" });
    expect(e).toContainEqual({ action: "actorOp", op: "toggleStatus", actorKey: "foe", args: { status: "restrain", active: false }, targetGmId: "gm1" });
    expect(e).toContainEqual({ action: "combatantOp", combatantId: "c2", op: "clearClinch", args: {}, targetGmId: "gm1" });
    expect(hero.unsetFlag).toHaveBeenCalledWith("exalted2e", "clinch");
    expect(render().mock.calls.at(-1)[1]).toMatchObject({ subAction: "throw", damage: 6, prone: true });
  });

  it("hold asks the GM for the initiative freeze", async () => {
    const { combat, hero, held } = foreign();
    await applyClinchSubAction(combat, hero, "hold");
    expect(held.update).not.toHaveBeenCalled();
    expect(emitted()).toEqual([{ action: "combatantOp", combatantId: "c2", op: "setInitiative", args: { value: 14 }, targetGmId: "gm1" }]);
  });
});

describe("releaseClinch", () => {
  it("clears flags on live combatants and lifts the restraint on a live actor", async () => {
    const heldActor = makeActor("Foe");
    const hero = makeCombatant("c1", makeActor("Hero"));
    const held = makeCombatant("c2", heldActor);
    await releaseClinch(hero, held);
    expect(hero.unsetFlag).toHaveBeenCalledWith("exalted2e", "clinch");
    expect(held.unsetFlag).toHaveBeenCalledWith("exalted2e", "clinch");
    expect(heldActor.toggleStatusEffect).toHaveBeenCalledWith("restrain", { active: false });
  });

  it("skips writes to deleted combatants and actors", async () => {
    const heldActor = makeActor("Ghost");   // id not present in game.actors
    const hero = makeCombatant("c1", makeActor("Hero"), { live: false });
    const held = makeCombatant("c2", heldActor);
    game.combats = { has: () => false };
    await releaseClinch(hero, held);
    expect(hero.unsetFlag).not.toHaveBeenCalled();
    expect(held.unsetFlag).not.toHaveBeenCalled();
    expect(heldActor.toggleStatusEffect).not.toHaveBeenCalled();
  });

  it("swallows server rejections and tolerates a missing held combatant", async () => {
    const heldActor = makeActor("Foe", 3, 2, { toggleStatusEffect: vi.fn().mockRejectedValue(new Error("gone")) });
    const hero = makeCombatant("c1", makeActor("Hero"));
    hero.unsetFlag.mockRejectedValue(new Error("rejected"));
    const held = makeCombatant("c2", heldActor);
    await expect(releaseClinch(hero, held)).resolves.toBeUndefined();
    await expect(releaseClinch(hero, undefined)).resolves.toBeUndefined();
  });
});
