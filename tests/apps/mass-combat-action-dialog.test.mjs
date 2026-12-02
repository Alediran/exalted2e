import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

const evaluate = vi.fn();
vi.mock("../../module/rolls/exalted-roll.mjs", () => ({
  ExaltedRoll: class { constructor(opts) { this.opts = opts; } evaluate() { return evaluate(this.opts); } },
}));
vi.mock("../../module/rolls/mass-combat-roll.mjs", () => ({ rollMassCombatAttack: vi.fn().mockResolvedValue() }));
vi.mock("../../module/rolls/unit-action-roll.mjs", () => ({
  rollCharge: vi.fn().mockResolvedValue(), rollChangeFormation: vi.fn().mockResolvedValue(),
  rollDisengage: vi.fn().mockResolvedValue(), rollSplitUnit: vi.fn().mockResolvedValue(),
  rollMergeUnits: vi.fn().mockResolvedValue(), rollRally: vi.fn().mockResolvedValue(),
  performSignalUnits: vi.fn().mockResolvedValue(), rollTurnUnit: vi.fn().mockResolvedValue(),
}));

const { MassCombatActionDialog } = await import("../../module/apps/mass-combat-action-dialog.mjs");
const mcRoll = await import("../../module/rolls/mass-combat-roll.mjs");
const unitRoll = await import("../../module/rolls/unit-action-roll.mjs");
const A = MassCombatActionDialog.DEFAULT_OPTIONS.actions;

const commander = ({ cha = 3, war = 4, perf = 2 } = {}) => ({
  name: "Cmdr",
  system: { attributes: { charisma: { value: cha } }, abilities: { war: { value: war }, performance: { value: perf } } },
});

function makeUnit(sys = {}) {
  return {
    id: "u1", name: "Legion", type: "unit",
    system: { magnitude: { value: 4 }, drill: 2, formation: "unordered", engaged: false, relayCommandPool: 0, commanderActor: commander(), ...sys },
    update: vi.fn().mockResolvedValue(),
    applyDVPenalty: vi.fn().mockResolvedValue(),
    applyDVBonus: vi.fn().mockResolvedValue(),
  };
}

const origUser = game.user;
const origActors = game.actors;
let unit;

function make({ unitSys, hesitating = false, inCombat = true } = {}) {
  unit = makeUnit(unitSys);
  const combatant = { actor: { id: "u1" }, flags: { exalted2e: { hesitating } }, unsetFlag: vi.fn().mockResolvedValue() };
  game.combat = inCombat ? { combatants: { find: fn => [combatant].find(fn), [Symbol.iterator]: function* () { yield combatant; } }, advanceCurrentByTicks: vi.fn().mockResolvedValue() } : null;
  game.user = { ...origUser, targets: new Set() };
  game.actors = { get: vi.fn(() => unit) };
  const resolve = vi.fn();
  const d = new MassCombatActionDialog({ unitActor: unit }, resolve);
  d.render = vi.fn(); d.close = vi.fn();
  return { d, combatant, resolve };
}

const el = (map = {}) => ({ querySelector: sel => map[sel] ?? null });
const setTarget = (actor) => { game.user.targets = new Set([{ actor }]); };
const find = (ctx, key) => ctx.actions.find(a => a.key === key);

beforeEach(() => { vi.clearAllMocks(); evaluate.mockReset(); });
afterEach(() => { game.user = origUser; game.actors = origActors; game.combat = null; });

describe("MassCombatActionDialog construction", () => {
  it("finds the unit's combatant", () => {
    const { d, combatant } = make();
    expect(d._combatant).toBe(combatant);
    expect(d._selectedRallySubEffect).toBe("second-wind");
  });
  it("has no combatant outside combat", () => {
    const { d } = make({ inCombat: false });
    expect(d._combat).toBeNull();
    expect(d._combatant).toBeNull();
  });
});

describe("MassCombatActionDialog._prepareContext", () => {
  it("blocks actions by hesitation, missing ranged rating, engagement and target", async () => {
    const { d } = make({ hesitating: true });
    const ctx = await d._prepareContext({});
    expect(ctx.hesitating).toBe(true);
    expect(find(ctx, "move").blocked).toBe(true);
    expect(find(ctx, "charge").blocked).toBe(true);
    expect(find(ctx, "ranged-attack").blocked).toBeTruthy();
    expect(find(ctx, "disengage").blocked).toBe(true);
    expect(find(ctx, "merge").blocked).toBe(true);
    expect(find(ctx, "close-attack").blocked).toBeFalsy();
    expect(ctx.unitName).toBe("Legion");
  });

  it("unblocks ranged, disengage and merge when satisfied", async () => {
    const { d } = make({ unitSys: { rangedCombatRating: 2, engaged: true } });
    setTarget({ type: "unit", name: "Foe", system: { magnitude: { value: 3 } } });
    const ctx = await d._prepareContext({});
    expect(find(ctx, "ranged-attack").blocked).toBeFalsy();
    expect(find(ctx, "disengage").blocked).toBeFalsy();
    expect(find(ctx, "merge").blocked).toBeFalsy();
    expect(ctx.hasTarget).toBe(true);
    expect(ctx.mergeResultMagnitude).toBe(5);   // min(5, 4 + ceil(3/2))
  });

  it("previews a rally using the better of War and Performance", async () => {
    const { d } = make({ unitSys: { commanderActor: commander({ cha: 3, war: 2, perf: 5 }) } });
    d._selectedAction = "rally";
    const ctx = await d._prepareContext({});
    expect(ctx.selectedNeedsRoll).toBe(true);
    expect(ctx.selectedPool).toBe(8);
    expect(ctx.selectedDiff).toBe(2);
    expect(ctx.selectedFormula).toContain("Performance 5");
    expect(ctx.showRallySubEffects).toBe(true);
    expect(ctx.rallySubEffects.map(r => r.key)).toEqual(["second-wind", "organisation", "numbers"]);
    expect(ctx.rallySubEffects[2]).toMatchObject({ disabled: true, disabledReason: "EX2E.RallyNumbersIneligible" });
  });

  it("previews a rally with War ahead, honouring the relay pool", async () => {
    const { d } = make({ unitSys: { commanderActor: commander({ cha: 1, war: 4, perf: 2 }), relayCommandPool: 9 } });
    d._selectedAction = "rally";
    const ctx = await d._prepareContext({});
    expect(ctx.selectedFormula).toContain("War 4");
    expect(ctx.selectedPool).toBe(9);
  });

  it("previews change-formation, with the engaged surcharge", async () => {
    const { d } = make({ unitSys: { engaged: true } });
    d._selectedAction = "change-formation";
    const ctx = await d._prepareContext({});
    expect(ctx.selectedPool).toBe(7);
    expect(ctx.selectedDiff).toBe(4);
    expect(ctx.selectedFormula).toContain("(+2 engaged)");
    expect(ctx.showFormationSelect).toBe(true);
    expect(ctx.showAttackedCheckbox).toBe(true);
    expect(ctx.formationOptions.find(o => o.current).value).toBe("unordered");
    const calm = make();
    calm.d._selectedAction = "change-formation";
    const c2 = await calm.d._prepareContext({});
    expect(c2.selectedDiff).toBe(2);
    expect(c2.selectedFormula).not.toContain("engaged");
  });

  it("notes a missing commander for roll actions", async () => {
    const { d } = make({ unitSys: { commanderActor: null } });
    d._selectedAction = "rally";
    const ctx = await d._prepareContext({});
    expect(ctx.selectedFormula).toBe("EX2E.JoinWarNoCommander");
    expect(ctx.selectedPool).toBeNull();
  });

  it("previews charge and turn", async () => {
    const charge = make();
    charge.d._selectedAction = "charge";
    const c1 = await charge.d._prepareContext({});
    expect([c1.selectedPool, c1.selectedDiff]).toEqual([7, 2]);
    const turn = make({ unitSys: { relayCommandPool: 10 } });
    turn.d._selectedAction = "turn";
    const c2 = await turn.d._prepareContext({});
    expect(c2.selectedPool).toBe(10);
    expect(c2.selectedFormula).toContain("= 10 dice");
  });

  it("shows split limits and merge info states", async () => {
    const split = make();
    split.d._selectedAction = "split";
    const c1 = await split.d._prepareContext({});
    expect(c1.showSplitInput).toBe(true);
    expect(c1.splitMaxMagnitude).toBe(3);
    const merge = make();
    merge.d._selectedAction = "merge";
    const c2 = await merge.d._prepareContext({});
    expect(c2).toMatchObject({ showMergeInfo: false, showMergeNoTarget: true, mergeTargetName: "" });
    setTarget({ type: "unit", name: "Foe", system: { magnitude: { value: 1 } } });
    const c3 = await merge.d._prepareContext({});
    expect(c3).toMatchObject({ showMergeInfo: true, showMergeNoTarget: false, mergeTargetName: "Foe" });
  });

  it("ignores a non-unit target, and reports a stored roll summary", async () => {
    const { d } = make();
    setTarget({ type: "character", system: {} });
    d._rollResult = { successes: 3, diff: 2 };
    const ctx = await d._prepareContext({});
    expect(ctx.hasTarget).toBe(false);
    expect(ctx.rollResultSummary).toContain("EX2E.RollResultSummary");
    expect(ctx.rollResultSummary).toContain("\"successes\":3");
  });

  it("enables the Numbers sub-effect when a shrunken larger unit is in the combat", async () => {
    const { d } = make();
    d._selectedAction = "rally";
    const other = { actor: { id: "u2", type: "unit", system: { magnitude: { value: 5 } } }, flags: { exalted2e: { magnitudeAtJoinWar: 6 } } };
    game.combat.combatants = [other];
    const ctx = await d._prepareContext({});
    expect(ctx.rallySubEffects[2].disabled).toBe(false);
  });
});

describe("MassCombatActionDialog select / roll", () => {
  it("selectAction stores the key and clears the roll", () => {
    const { d } = make();
    d._rollResult = {};
    A.selectAction.call(d, {}, { dataset: { actionKey: "aim" } });
    expect(d._selectedAction).toBe("aim");
    expect(d._rollResult).toBeNull();
    expect(d.render).toHaveBeenCalled();
  });

  it("rolls a rally pool against magnitude minus drill", async () => {
    evaluate.mockResolvedValue({ successes: 3, diceDetails: [8] });
    const { d } = make();
    d._selectedAction = "rally";
    await A.roll.call(d, {}, {});
    expect(evaluate).toHaveBeenCalledWith({ pool: 7 });
    expect(d._rollResult).toEqual({ pool: 7, successes: 3, diceDetails: [8], success: true, diff: 2 });
  });

  it("rolls a charge pool as Cha + War", async () => {
    evaluate.mockResolvedValue({ successes: 1, diceDetails: [] });
    const { d } = make({ unitSys: { commanderActor: commander({ cha: 2, war: 1 }) } });
    d._selectedAction = "charge";
    await A.roll.call(d, {}, {});
    expect(evaluate).toHaveBeenCalledWith({ pool: 3 });
    expect(d._rollResult.success).toBe(false);
  });

  it("rolls change-formation with the attacked-since-last-action surcharge", async () => {
    evaluate.mockResolvedValue({ successes: 3, diceDetails: [] });
    const { d } = make();
    d._selectedAction = "change-formation";
    d.element = el({ '[name="attackedSinceLastAction"]': { checked: true } });
    await A.roll.call(d, {}, {});
    expect(d._rollResult.diff).toBe(3);
    expect(d._rollResult.success).toBe(true);
    d.element = null;
    await A.roll.call(d, {}, {});
    expect(d._rollResult.diff).toBe(2);
  });

  it("refuses to roll without a commander or with an empty pool", async () => {
    const none = make({ unitSys: { commanderActor: null } });
    none.d._selectedAction = "rally";
    await A.roll.call(none.d, {}, {});
    expect(evaluate).not.toHaveBeenCalled();
    const zero = make({ unitSys: { commanderActor: { system: {} } } });
    zero.d._selectedAction = "charge";
    await A.roll.call(zero.d, {}, {});
    expect(ui.notifications.warn).toHaveBeenCalledWith("EX2E.CannotRollZeroPool");
    expect(evaluate).not.toHaveBeenCalled();
  });
});

describe("MassCombatActionDialog confirm", () => {
  const confirm = (d) => A.confirm.call(d, {}, {});

  it("warns when nothing was selected", async () => {
    const { d, resolve } = make();
    await confirm(d);
    expect(ui.notifications.warn).toHaveBeenCalledWith("EX2E.JoinWarRollFirst");
    expect(resolve).not.toHaveBeenCalled();
  });

  it("ignores an unknown action key", async () => {
    const { d, resolve } = make();
    d._selectedAction = "bogus";
    await confirm(d);
    expect(resolve).not.toHaveBeenCalled();
  });

  it("refuses a blocked action", async () => {
    const { d, resolve } = make({ hesitating: true });
    d._selectedAction = "move";
    await confirm(d);
    expect(ui.notifications.warn).toHaveBeenCalled();
    expect(resolve).not.toHaveBeenCalled();
    const ranged = make();
    ranged.d._selectedAction = "ranged-attack";
    await confirm(ranged.d);
    expect(ranged.resolve).not.toHaveBeenCalled();
    const dis = make();
    dis.d._selectedAction = "disengage";
    await confirm(dis.d);
    expect(dis.resolve).not.toHaveBeenCalled();
    const merge = make();
    merge.d._selectedAction = "merge";
    await confirm(merge.d);
    expect(merge.resolve).not.toHaveBeenCalled();
  });

  it("close attack: attacks, advances 5 ticks and applies -2 parry/dodge penalties", async () => {
    const { d, resolve } = make();
    d._selectedAction = "close-attack";
    await confirm(d);
    expect(mcRoll.rollMassCombatAttack).toHaveBeenCalledWith(unit, { ranged: false });
    expect(game.combat.advanceCurrentByTicks).toHaveBeenCalledWith(5);
    expect(unit.applyDVPenalty).toHaveBeenCalledWith("parry", 2, { label: "EX2E.ActionAttackClose" });
    expect(unit.applyDVPenalty).toHaveBeenCalledWith("dodge", 2, { label: "EX2E.ActionAttackClose" });
    expect(resolve).toHaveBeenCalledWith(true);
    expect(d.close).toHaveBeenCalled();
  });

  it("ranged attack passes ranged:true", async () => {
    const { d } = make({ unitSys: { rangedCombatRating: 3 } });
    d._selectedAction = "ranged-attack";
    await confirm(d);
    expect(mcRoll.rollMassCombatAttack).toHaveBeenCalledWith(unit, { ranged: true });
  });

  it("guard grants a DV bonus and aim sets the aim bonus", async () => {
    const guard = make();
    guard.d._selectedAction = "guard";
    await confirm(guard.d);
    expect(unit.applyDVBonus).toHaveBeenCalledWith(1, { label: "EX2E.GuardEffect" });
    const aim = make();
    aim.d._selectedAction = "aim";
    await confirm(aim.d);
    expect(unit.update).toHaveBeenCalledWith({ "system.aimBonus": 3 });
    expect(unit.applyDVBonus).not.toHaveBeenCalled();
  });

  it("charge, turn, disengage and signal delegate to their rollers", async () => {
    const run = async (key, fn) => {
      const { d } = make({ unitSys: { engaged: true } });
      d._selectedAction = key;
      await confirm(d);
      expect(fn).toHaveBeenCalledWith(unit);
    };
    await run("charge", unitRoll.rollCharge);
    await run("turn", unitRoll.rollTurnUnit);
    await run("disengage", unitRoll.rollDisengage);
    await run("signal", unitRoll.performSignalUnits);
  });

  it("change-formation passes the chosen formation and stored roll", async () => {
    const { d } = make();
    d._selectedAction = "change-formation";
    d._rollResult = { pool: 5, successes: 3, diceDetails: [9], success: true, diff: 2 };
    d.element = el({ "select[name='targetFormation']": { value: "close" }, '[name="attackedSinceLastAction"]': { checked: true } });
    await confirm(d);
    expect(unitRoll.rollChangeFormation).toHaveBeenCalledWith(unit, {
      newFormation: "close", attackedSinceLastAction: true, pool: 5, successes: 3, diceDetails: [9], success: true, diff: 2,
    });
  });

  it("change-formation without a roll or form defaults sensibly", async () => {
    const { d } = make();
    d._selectedAction = "change-formation";
    d.element = null;
    await confirm(d);
    expect(unitRoll.rollChangeFormation).toHaveBeenCalledWith(unit, {
      newFormation: "unordered", attackedSinceLastAction: false, pool: 0, successes: 0, diceDetails: [], success: false, diff: 1,
    });
  });

  it("split reads the new unit magnitude (default 1)", async () => {
    const a = make();
    a.d._selectedAction = "split";
    a.d.element = el({ '[name="newUnitMagnitude"]': { value: "2" } });
    await confirm(a.d);
    expect(unitRoll.rollSplitUnit).toHaveBeenCalledWith(unit, { newUnitMagnitude: 2 });
    const b = make();
    b.d._selectedAction = "split";
    b.d.element = null;
    await confirm(b.d);
    expect(unitRoll.rollSplitUnit).toHaveBeenLastCalledWith(unit, { newUnitMagnitude: 1 });
  });

  it("merge combines magnitudes with the targeted unit", async () => {
    const { d } = make();
    const target = { type: "unit", system: { magnitude: { value: 2 } } };
    setTarget(target);
    d._selectedAction = "merge";
    await confirm(d);
    expect(unitRoll.rollMergeUnits).toHaveBeenCalledWith(unit, target, { resultMagnitude: 5 });
  });

  it("an absorbed unit skips the housekeeping", async () => {
    const { d, resolve } = make();
    const target = { type: "unit", system: { magnitude: { value: 2 } } };
    setTarget(target);
    d._selectedAction = "merge";
    game.actors.get = vi.fn(() => undefined);
    await confirm(d);
    expect(game.combat.advanceCurrentByTicks).not.toHaveBeenCalled();
    expect(resolve).not.toHaveBeenCalled();
    expect(d.close).toHaveBeenCalled();
  });

  it("rally uses the selected sub-effect and leaves hesitation to the rally roller", async () => {
    const { d, combatant } = make({ hesitating: true });
    d._selectedAction = "rally";
    d._rollResult = { pool: 6, successes: 2, diceDetails: [], success: true, diff: 2 };
    d.element = el({ '[name="rallySubEffect"]:checked': { value: "organisation" } });
    await confirm(d);
    expect(unitRoll.rollRally).toHaveBeenCalledWith(unit, expect.objectContaining({ subEffect: "organisation", pool: 6, success: true }));
    expect(combatant.unsetFlag).not.toHaveBeenCalled();
    const bare = make();
    bare.d._selectedAction = "rally";
    bare.d.element = null;
    await confirm(bare.d);
    expect(unitRoll.rollRally).toHaveBeenLastCalledWith(unit, expect.objectContaining({ subEffect: "second-wind", pool: 0, diff: 1 }));
  });

  it("a successful non-rally action clears hesitation", async () => {
    const { d, combatant } = make({ hesitating: true });
    d._selectedAction = "guard";
    await confirm(d);
    expect(combatant.unsetFlag).toHaveBeenCalledWith("exalted2e", "hesitating");
  });

  it("outside combat no ticks advance", async () => {
    const { d, resolve } = make({ inCombat: false });
    d._selectedAction = "guard";
    await confirm(d);
    expect(resolve).toHaveBeenCalledWith(true);
  });

  it("a plain action posts no chat card", async () => {
    const { d } = make();
    d._selectedAction = "inactive";   // no roll, default branch: nothing posted
    await confirm(d);
    expect(ChatMessage.create).not.toHaveBeenCalled();
  });
});

describe("MassCombatActionDialog._postActionChatCard", () => {
  it("posts a bare card without a roll result", async () => {
    const { d } = make();
    await d._postActionChatCard({ key: "rally", labelKey: "EX2E.ActionRally" }, null);
    expect(ChatMessage.create).toHaveBeenCalledTimes(1);
    expect(ChatMessage.getSpeaker).toHaveBeenCalledWith({ actor: unit });
  });

  it.each([
    ["rally", true, "EX2E.RallySuccess"], ["rally", false, "EX2E.RallyFailed"],
    ["change-formation", true, "EX2E.FormationChanged"], ["change-formation", false, "EX2E.FormationChangeFailed"],
    ["turn", true, "EX2E.ActionSucceeded"], ["turn", false, "EX2E.ActionFailed"],
  ])("%s success=%s -> %s", async (key, success, outcomeKey) => {
    const { d } = make();
    d._rollResult = { success, successes: 2, diff: 2 };
    await d._postActionChatCard({ key, labelKey: "EX2E.X" }, "close");
    const content = ChatMessage.create.mock.calls.at(-1)[0].content;
    expect(content).toContain(outcomeKey);
    if (key === "change-formation" && success) expect(content).toContain("EX2E.FormationClose");
  });
});

describe("MassCombatActionDialog cancel / close / prompt", () => {
  it("cancel resolves null and close without a result resolves null", () => {
    const a = make();
    A.cancel.call(a.d, {}, {});
    expect(a.resolve).toHaveBeenCalledWith(null);
    const b = make();
    b.d._onClose({});
    expect(b.resolve).toHaveBeenCalledWith(null);
    const c = make();
    c.d._resolved = true;
    c.d._onClose({});
    expect(c.resolve).not.toHaveBeenCalled();
  });

  it("prompt renders and resolves via the dialog", async () => {
    const { } = make();
    const spy = vi.spyOn(MassCombatActionDialog.prototype, "render").mockImplementation(function () { this._onClose({}); });
    await expect(MassCombatActionDialog.prompt({ unitActor: unit })).resolves.toBeNull();
    spy.mockRestore();
  });
});
