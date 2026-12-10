import { vi, describe, it, expect, beforeEach } from "vitest";

const rollState = { successes: 3, botch: false, last: null };
vi.mock("../../module/rolls/exalted-roll.mjs", () => ({
  ExaltedRoll: class {
    constructor(opts) { this.opts = opts; rollState.last = this; }
    async evaluate() { this.successes = rollState.successes; this.botch = rollState.botch; this.toMessage = vi.fn().mockResolvedValue(null); this.present = vi.fn().mockResolvedValue(null); return this; }
  },
}));

import { ArtifactCraftingDialog } from "../../module/dialogs/artifact-crafting-dialog.mjs";
import { fakeEl, fakeRoot } from "../_helpers/fake-dom.mjs";

const actions = ArtifactCraftingDialog.DEFAULT_OPTIONS.actions;

function makeActor(over = {}) {
  const projects = over.projects ?? [{ id: "p1", seasonsElapsed: 1, currentSuccesses: 5, targetSuccesses: 10 }];
  return {
    name: "Smith",
    system: {
      exaltType: over.exaltType ?? "solar",
      attributes: { dexterity: { value: 3 } },
      abilities: { craft: { value: 2, specialties: [] } },
      artifactProjects: projects,
    },
    items: over.items ?? [],
    update: vi.fn().mockResolvedValue(null),
  };
}

function make(over = {}) {
  const actor = over.actor ?? makeActor();
  const project = over.project ?? { id: "p1", name: "Sword", targetSuccesses: 10, currentSuccesses: 5, rating: 3 };
  const resolve = vi.fn();
  const d = new ArtifactCraftingDialog({ actor, project, craftExcellencies: over.exc ?? [], craftCharms: over.charms ?? [] }, resolve);
  d.render = vi.fn(); d.close = vi.fn();
  return { d, actor, project, resolve };
}

function pipTrack(values, hiddenName, hiddenValue = "0") {
  const hidden = fakeEl({ value: hiddenValue });
  const pips = values.map(v => fakeEl({ dataset: { value: String(v) }, disabled: false }));
  const track = fakeEl({ querySelectorAll: () => pips, querySelector: sel => (sel === `[name='${hiddenName}']` ? hidden : null) });
  return { track, hidden, pips };
}

beforeEach(() => { rollState.successes = 3; rollState.botch = false; vi.spyOn(console, "error").mockImplementation(() => {}); });

describe("ArtifactCraftingDialog title / _prepareContext extras", () => {
  it("title is localised", () => {
    expect(make().d.title).toBe("EX2E.ArtifactCraftingTitle");
  });

  it("preroll context includes workshop options with signed labels and assistant bonus", async () => {
    const { d } = make({ project: { id: "p1", name: "S", targetSuccesses: 10, workshop: "flawless",
      assistants: { mortalAides: 5, lesserArtisans: 2, greaterArtisans: 1, mightyArtisans: 1 } } });
    const ctx = await d._prepareContext({});
    expect(ctx.workshopOptions.map(o => o.value)).toEqual(["rudimentary", "basic", "masters", "flawless", "ideal"]);
    expect(ctx.workshopOptions.filter(o => o.selected).map(o => o.value)).toEqual(["flawless"]);
    expect(ctx.workshopOptions.every(o => /\([+-]?\d+\)$/.test(o.label))).toBe(true);
    expect(ctx.assistantBonus).toBe(1 + 1 + 4 + 6);
    expect(ctx.wordsAsWorkshop).toBe(false);
  });

  it("detects Words-as-Workshop charm and names it", async () => {
    const waiver = { type: "charm", name: "Words Charm", system: { duration: "permanent", wordsAsWorkshop: true } };
    const { d } = make({ actor: makeActor({ items: [waiver] }) });
    const ctx = await d._prepareContext({});
    expect(ctx.wordsAsWorkshop).toBe(true);
    expect(ctx.waiverName).toBe("Words Charm");
  });

  it("result phase adds second-excellency and assistant successes and labels the tier", async () => {
    const { d } = make();
    d._rollResult = { successes: 2, botch: false };
    d._secondExcSucc = 1; d._assistantBonus = 2;
    const ctx = await d._prepareContext({});
    expect(ctx.phase).toBe("result");
    expect(ctx.successes).toBe(5);
    expect(ctx.outcome.newSuccesses).toBe(10);
    expect(ctx.outcome.tier).toBe("completed");
    expect(ctx.tierLabel).toBe("EX2E.ArtifactTierCompleted");
    expect(ctx.progressPct).toBe(100);
  });
});

describe("ArtifactCraftingDialog._onRender", () => {
  function setup() {
    const { d } = make();
    const first = pipTrack([1, 2, 3], "firstExcDice");
    const second = pipTrack([1, 2], "secondExcSucc");
    const attr = fakeEl();
    d.element = fakeRoot({
      "[name='rollAttribute']": attr,
      ".exc-pip-track[data-exc='first']": first.track,
      ".exc-pip-track[data-exc='second']": second.track,
    });
    return { d, first, second, attr };
  }

  it("does nothing outside the preroll phase", () => {
    const { d } = make();
    d.element = { querySelector: () => { throw new Error("should not query"); } };
    expect(() => d._onRender({ phase: "result" }, {})).not.toThrow();
  });

  it("attribute change updates the attribute and re-renders", () => {
    const { d, attr } = setup();
    d._onRender({ phase: "preroll", firstExcMax: 3, secondExcMax: 2 }, {});
    attr.fire("change", { target: { value: "perception" } });
    expect(d._attribute).toBe("perception");
    expect(d.render).toHaveBeenCalled();
  });

  it("disables pips above the cap and toggles on click", () => {
    const { d, first, second } = setup();
    d._onRender({ phase: "preroll", firstExcMax: 2, secondExcMax: 1 }, {});
    expect(first.pips.map(p => p.disabled)).toEqual([false, false, true]);
    expect(second.pips.map(p => p.disabled)).toEqual([false, true]);
    const pip = v => ({ target: { closest: () => ({ dataset: { value: String(v) } }) } });
    first.track.fire("click", pip(2));
    expect(first.hidden.value).toBe(2);
    expect(first.pips[1].classList.contains("is-filled")).toBe(true);
    first.track.fire("click", pip(2));
    expect(first.hidden.value).toBe(0);
    second.track.fire("click", pip(1));
    expect(second.hidden.value).toBe(1);
    second.track.fire("click", pip(1));
    expect(second.hidden.value).toBe(0);
    first.track.fire("click", { target: { closest: () => null } });
    second.track.fire("click", { target: { closest: () => null } });
    expect(first.hidden.value).toBe(0);
  });

  it("defaults caps to zero when missing from context", () => {
    const { d, first } = setup();
    d._onRender({ phase: "preroll" }, {});
    expect(first.pips.every(p => p.disabled)).toBe(true);
  });

  it("tolerates missing tracks", () => {
    const { d } = make();
    d.element = fakeRoot();
    expect(() => d._onRender({ phase: "preroll" }, {})).not.toThrow();
  });
});

describe("ArtifactCraftingDialog roll action", () => {
  function rollSetup({ values = {}, thirdChecked = false, checkedCharms = [], exc = [], actor } = {}) {
    const ctx = make({ exc, actor });
    const defaults = { charmDice: "2", stunt: "1", firstExcDice: "0", secondExcSucc: "0", workshop: "basic",
      assist_mortalAides: "5", assist_lesserArtisans: "2", assist_greaterArtisans: "", assist_mightyArtisans: "x", ...values };
    const map = {};
    for (const [k, v] of Object.entries(defaults)) map[`[name=${k}]`] = fakeEl({ value: v });
    map["[name=thirdExcActive]"] = fakeEl({ checked: thirdChecked });
    ctx.d.element = fakeRoot(map, { "[name=selectedCharms]:checked": checkedCharms });
    return ctx;
  }

  it("rolls with the computed pool, bumps seasons, stores workshop/assistants and re-renders", async () => {
    const { d, actor } = rollSetup({ values: { firstExcDice: "2", secondExcSucc: "1" } });
    await actions.roll.call(d, {}, {});
    // pool = dex 3 + craft 2 + charmDice 2 + firstExc 2 + workshop(basic = -2)
    expect(rollState.last.opts.pool).toBe(7);
    expect(rollState.last.opts.stunt).toBe(1);
    expect(rollState.last.opts.actorName).toBe("Smith");
    expect(d._secondExcSucc).toBe(1);
    expect(d._assistantBonus).toBe(1 + 1);
    expect(d._rollResult).toBe(rollState.last);
    const projects = actor.update.mock.calls[0][0]["system.artifactProjects"];
    expect(projects[0]).toMatchObject({ seasonsElapsed: 2, workshop: "basic",
      assistants: { mortalAides: 5, lesserArtisans: 2, greaterArtisans: 0, mightyArtisans: 0 } });
    expect(d._project).toBe(projects[0]);
    expect(d.render).toHaveBeenCalled();
  });

  it("activates matching excellency, third and selected charms", async () => {
    const mk = type => ({ system: { excellency: type }, activateCharm: vi.fn().mockResolvedValue(null) });
    const first = mk("first"), second = mk("second"), third = mk("third");
    const picked = { activateCharm: vi.fn().mockResolvedValue(null) };
    const actor = makeActor();
    actor.items = { get: id => (id === "c1" ? picked : undefined) };
    const { d } = rollSetup({
      values: { firstExcDice: "1", secondExcSucc: "1" }, thirdChecked: true, exc: [first, second, third], actor,
      checkedCharms: [{ dataset: { charmId: "c1" } }, { dataset: { charmId: "missing" } }],
    });
    // actor.items must serve both artifactPool-free lookups: actorHasWordsAsWorkshop iterates items
    actor.items[Symbol.iterator] = function* () {};
    await actions.roll.call(d, {}, {});
    expect(first.activateCharm).toHaveBeenCalledTimes(1);
    expect(second.activateCharm).toHaveBeenCalledTimes(1);
    expect(third.activateCharm).toHaveBeenCalledTimes(1);
    expect(picked.activateCharm).toHaveBeenCalledTimes(1);
  });

  it("skips excellency activation when no matching charm is owned", async () => {
    const { d } = rollSetup({ values: { firstExcDice: "1", secondExcSucc: "1" }, thirdChecked: true });
    await actions.roll.call(d, {}, {});
    expect(d._rollResult).toBeTruthy();
  });

  it("does not update the actor when the project is not in artifactProjects", async () => {
    const { d, actor } = rollSetup({ actor: makeActor({ projects: [{ id: "other" }] }) });
    await actions.roll.call(d, {}, {});
    expect(actor.update).not.toHaveBeenCalled();
  });

  it("floors the pool at 1 and applies the Words-as-Workshop floor", async () => {
    const actor = makeActor({ items: [{ type: "charm", system: { duration: "permanent", wordsAsWorkshop: true } }] });
    actor.system.attributes.dexterity.value = 0;
    actor.system.abilities.craft.value = 0;
    const { d } = rollSetup({ actor, values: { charmDice: "0", workshop: "rudimentary" } });
    await actions.roll.call(d, {}, {});
    expect(rollState.last.opts.pool).toBe(1);
  });

  it("reports an error to the user when the roll fails, and still re-renders", async () => {
    const { d } = rollSetup();
    d.element = { querySelector: () => { throw new Error("boom"); }, querySelectorAll: () => [] };
    ui.notifications.error.mockClear();
    await actions.roll.call(d, {}, {});
    expect(ui.notifications.error).toHaveBeenCalledWith("EX2E.ArtifactCraftingError");
    expect(d.render).toHaveBeenCalled();
  });
});

describe("ArtifactCraftingDialog save / abandon", () => {
  it("save records progress without a status change", async () => {
    const { d, actor, resolve } = make();
    d._rollResult = { successes: 2, botch: false };
    await actions.save.call(d, {}, {});
    const p = actor.update.mock.calls[0][0]["system.artifactProjects"][0];
    expect(p.currentSuccesses).toBe(7);
    expect(p.status).toBeUndefined();
    expect(resolve).toHaveBeenCalledWith(true);
    expect(d._resolved).toBe(true);
    expect(d.close).toHaveBeenCalled();
  });

  it("save marks the project completed when the target is reached (including extras)", async () => {
    const { d, actor } = make();
    d._rollResult = { successes: 2, botch: false };
    d._secondExcSucc = 2; d._assistantBonus = 1;
    await actions.save.call(d, {}, {});
    const p = actor.update.mock.calls[0][0]["system.artifactProjects"][0];
    expect(p).toMatchObject({ currentSuccesses: 10, status: "completed" });
  });

  it("save marks the project botched on a botch at zero successes", async () => {
    const actor = makeActor({ projects: [{ id: "p1", currentSuccesses: 0 }] });
    const { d } = make({ actor, project: { id: "p1", name: "S", targetSuccesses: 10, currentSuccesses: 0 } });
    d._rollResult = { successes: 0, botch: true };
    await actions.save.call(d, {}, {});
    expect(actor.update.mock.calls[0][0]["system.artifactProjects"][0].status).toBe("botched");
  });

  it("save on a setback reduces progress and keeps status", async () => {
    const { d, actor } = make();
    d._rollResult = { successes: 0, botch: true };
    await actions.save.call(d, {}, {});
    const p = actor.update.mock.calls[0][0]["system.artifactProjects"][0];
    expect(p.currentSuccesses).toBe(0);
    expect(p.status).toBeUndefined();
  });

  it("save with an unknown project skips the update but still resolves", async () => {
    const { d, actor, resolve } = make({ actor: makeActor({ projects: [] }) });
    d._rollResult = { successes: 1, botch: false };
    await actions.save.call(d, {}, {});
    expect(actor.update).not.toHaveBeenCalled();
    expect(resolve).toHaveBeenCalledWith(true);
  });

  it("abandon marks the project botched and closes", async () => {
    const { d, actor, resolve } = make();
    await actions.abandon.call(d, {}, {});
    expect(actor.update.mock.calls[0][0]["system.artifactProjects"][0].status).toBe("botched");
    expect(resolve).toHaveBeenCalledWith(true);
    expect(d.close).toHaveBeenCalled();
  });

  it("abandon with an unknown project skips the update", async () => {
    const { d, actor } = make({ actor: makeActor({ projects: [] }) });
    await actions.abandon.call(d, {}, {});
    expect(actor.update).not.toHaveBeenCalled();
    expect(d._resolved).toBe(true);
  });
});

describe("ArtifactCraftingDialog.open partitioning", () => {
  it("splits craft charms into ordered excellencies and plain charms", async () => {
    const mk = (id, excellency, ability = "craft") => ({ id, type: "charm", system: { ability, excellency } });
    const items = [mk("t", "third"), mk("n", "none"), mk("f", "first"), mk("s", "second"), mk("x", undefined),
      mk("m", "none", "melee"), { id: "w", type: "weapon", system: {} }];
    const actor = { items: { filter: fn => items.filter(fn) } };
    const spy = vi.spyOn(ArtifactCraftingDialog.prototype, "render").mockImplementation(function () {
      this.render.__opts = { exc: this._craftExcellencies, charms: this._craftCharms };
      ArtifactCraftingDialog.__seen = { exc: this._craftExcellencies, charms: this._craftCharms };
      return Promise.resolve();
    });
    ArtifactCraftingDialog.open({ id: "p" }, actor);
    expect(ArtifactCraftingDialog.__seen.exc.map(c => c.id)).toEqual(["f", "s", "t"]);
    expect(ArtifactCraftingDialog.__seen.charms.map(c => c.id)).toEqual(["n", "x"]);
    spy.mockRestore();
  });
});
