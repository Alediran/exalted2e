import { vi, describe, it, expect, beforeEach } from "vitest";

// Deterministic roller: each evaluate() pops the next success count for that pool.
const rollQueue = [];
vi.mock("../../module/rolls/exalted-roll.mjs", () => ({
  ExaltedRoll: class {
    constructor(opts) { this.pool = opts.pool; }
    async evaluate() { return { pool: this.pool, successes: rollQueue.shift() ?? 0 }; }
  },
}));

const { ghostSummonFlow } = await import("../../module/ui/ghost-summon-flow.mjs");

const AppBase = foundry.applications.api.ApplicationV2;
let rendered;

function makeActor(overrides = {}) {
  return {
    name: "Mage",
    system: {
      attributes: { wits: { value: 3 } },
      abilities:  { occult: { value: 2 } },
      willpower:  { value: 5 },
      essence:    { value: 3 },
      ...overrides,
    },
  };
}

/** Run the flow with a setup-dialog result; return the GhostContestApp instance (or null). */
async function start(setup, actor = makeActor(), spell = { name: "Summon Ghost" }) {
  foundry.applications.api.DialogV2.prompt.mockResolvedValueOnce(setup);
  await ghostSummonFlow(actor, spell);
  return rendered.at(-1)?.self ?? null;
}

beforeEach(() => {
  rollQueue.length = 0;
  rendered = [];
  vi.spyOn(AppBase.prototype, "render").mockImplementation(function (arg) {
    rendered.push({ self: this, arg });
    return Promise.resolve();
  });
  vi.spyOn(AppBase.prototype, "close").mockImplementation(function () {
    this._closed = true;
    return Promise.resolve();
  });
  foundry.applications.api.DialogV2.prompt.mockReset();
  foundry.applications.handlebars.renderTemplate.mockClear();
  ChatMessage.create.mockClear();
  ChatMessage.getSpeaker.mockClear();
});

const act = (app, name) => app.constructor.DEFAULT_OPTIONS.actions[name].call(app);

describe("ghostSummonFlow entry", () => {
  it("does nothing without an actor", async () => {
    await ghostSummonFlow(null, {});
    expect(foundry.applications.api.DialogV2.prompt).not.toHaveBeenCalled();
    expect(rendered).toHaveLength(0);
  });

  it("does not open the contest when the setup dialog is cancelled", async () => {
    const app = await start(null);
    expect(app).toBeNull();
  });

  it("opens the contest with the caster pool (Wits + Occult) and ghost pool (WP + Essence)", async () => {
    const app = await start({ ghostName: "Old Wail", ghostWp: 4, ghostEss: 3 });
    expect(rendered.at(-1).arg).toBe(true);
    const ctx = await app._prepareContext({});
    expect(ctx).toMatchObject({
      actorName: "Mage", casterPool: 5, casterWp: 5,
      ghostName: "Old Wail", ghostPool: 7, ghostWp: 4,
      rounds: [], outcome: null, isOver: false,
    });
    expect(app.title).toBe("EX2E.GhostContestTitle");
  });

  it("treats missing attributes, abilities and willpower as zero", async () => {
    const app = await start({ ghostName: "G", ghostWp: 1, ghostEss: 1 }, { name: "Bare", system: {} });
    const ctx = await app._prepareContext({});
    expect(ctx.casterPool).toBe(0);
    expect(ctx.casterWp).toBe(0);
  });
});

describe("setup dialog", () => {
  function getPromptConfig() {
    foundry.applications.api.DialogV2.prompt.mockResolvedValueOnce(null);
    return ghostSummonFlow(makeActor(), {}).then(() => foundry.applications.api.DialogV2.prompt.mock.calls.at(-1)[0]);
  }
  const button = (vals) => ({ form: { elements: Object.fromEntries(
    Object.entries(vals).map(([k, v]) => [k, { value: v }])) } });

  it("builds the form with localised labels and a title", async () => {
    const cfg = await getPromptConfig();
    expect(cfg.window.title).toBe("EX2E.GhostSummonSetupTitle");
    expect(cfg.ok.label).toBe("EX2E.Confirm");
    for (const k of ["GhostSummonGhostName", "GhostSummonGhostWP", "GhostSummonGhostEss"])
      expect(cfg.content).toContain(`EX2E.${k}`);
  });

  it("callback trims the name and parses numbers", async () => {
    const cfg = await getPromptConfig();
    expect(cfg.ok.callback({}, button({ ghostName: "  Shade ", ghostWp: "7", ghostEss: "4" })))
      .toEqual({ ghostName: "Shade", ghostWp: 7, ghostEss: 4 });
  });

  it("callback falls back to 5 WP / 2 Essence for unparsable numbers", async () => {
    const cfg = await getPromptConfig();
    expect(cfg.ok.callback({}, button({ ghostName: "Shade", ghostWp: "x", ghostEss: "" })))
      .toEqual({ ghostName: "Shade", ghostWp: 5, ghostEss: 2 });
  });

  it("callback returns null for a blank ghost name (flow aborts)", async () => {
    const cfg = await getPromptConfig();
    expect(cfg.ok.callback({}, button({ ghostName: "   ", ghostWp: "5", ghostEss: "2" }))).toBeNull();
    expect(cfg.ok.callback({}, { form: { elements: {} } })).toBeNull();
  });
});

describe("contest rounds", () => {
  it("caster wins a round on more successes: ghost loses 1 WP", async () => {
    const app = await start({ ghostName: "G", ghostWp: 2, ghostEss: 1 });
    rollQueue.push(3, 1);
    await act(app, "rollRound");
    const ctx = await app._prepareContext({});
    expect(ctx.ghostWp).toBe(1);
    expect(ctx.casterWp).toBe(5);
    expect(ctx.rounds).toEqual([{ roundNum: 1, casterSuccesses: 3, ghostSuccesses: 1, loser: "ghost" }]);
    expect(ctx.outcome).toBeNull();
    expect(rendered.at(-1).arg).toEqual({ force: true });
  });

  it("a tie goes to the caster", async () => {
    const app = await start({ ghostName: "G", ghostWp: 3, ghostEss: 1 });
    rollQueue.push(2, 2);
    await act(app, "rollRound");
    const ctx = await app._prepareContext({});
    expect(ctx.rounds[0].loser).toBe("ghost");
    expect(ctx.ghostWp).toBe(2);
  });

  it("ghost wins a round on more successes: caster loses 1 WP", async () => {
    const app = await start({ ghostName: "G", ghostWp: 3, ghostEss: 1 });
    rollQueue.push(0, 4);
    await act(app, "rollRound");
    const ctx = await app._prepareContext({});
    expect(ctx.casterWp).toBe(4);
    expect(ctx.rounds[0]).toMatchObject({ loser: "caster", roundNum: 1 });
  });

  it("ends as a caster victory when ghost WP hits 0, and refuses further rounds", async () => {
    const app = await start({ ghostName: "G", ghostWp: 1, ghostEss: 1 });
    rollQueue.push(5, 0);
    await act(app, "rollRound");
    let ctx = await app._prepareContext({});
    expect(ctx).toMatchObject({ outcome: "caster", isOver: true, ghostWp: 0 });
    rollQueue.push(1, 9);
    await act(app, "rollRound");
    ctx = await app._prepareContext({});
    expect(ctx.rounds).toHaveLength(1);
    expect(rollQueue).toHaveLength(2);
  });

  it("ends as a ghost victory when caster WP hits 0", async () => {
    const app = await start({ ghostName: "G", ghostWp: 5, ghostEss: 1 }, makeActor({ willpower: { value: 1 } }));
    rollQueue.push(0, 3);
    await act(app, "rollRound");
    const ctx = await app._prepareContext({});
    expect(ctx).toMatchObject({ outcome: "ghost", isOver: true, casterWp: 0 });
  });
});

describe("conclude", () => {
  it("does nothing while the contest is unresolved", async () => {
    const app = await start({ ghostName: "G", ghostWp: 2, ghostEss: 1 });
    await act(app, "conclude");
    expect(ChatMessage.create).not.toHaveBeenCalled();
    expect(app._closed).toBeUndefined();
  });

  it("posts a bound result with duration = remaining WP x Essence weeks and closes", async () => {
    const app = await start({ ghostName: "Old Wail", ghostWp: 1, ghostEss: 1 });
    rollQueue.push(2, 0);
    await act(app, "rollRound");
    await act(app, "conclude");
    const [tpl, data] = foundry.applications.handlebars.renderTemplate.mock.calls.at(-1);
    expect(tpl).toBe("systems/exalted2e/templates/chat/ghost-summon-result.hbs");
    expect(data).toMatchObject({
      actorName: "Mage", spellName: "Summon Ghost", ghostName: "Old Wail",
      outcome: "caster", totalRounds: 1,
    });
    // casterWp 5 x essence 3 = 15 weeks, formatted through the mocked i18n
    expect(data.outcomeText).toContain("EX2E.GhostSummonResultBound");
    expect(data.outcomeText).toContain("Old Wail");
    expect(data.outcomeText).toContain("EX2E.SummonDurationWeeks");
    expect(data.outcomeText).toContain("15");
    expect(ChatMessage.create).toHaveBeenCalledWith(expect.objectContaining({ content: "<div>mock card</div>" }));
    expect(ChatMessage.getSpeaker).toHaveBeenCalledWith({ actor: expect.objectContaining({ name: "Mage" }) });
    expect(app._closed).toBe(true);
  });

  it("posts a failed result with no duration when the ghost wins; essence defaults to 1; no spell name", async () => {
    const actor = makeActor({ willpower: { value: 1 }, essence: undefined });
    const app = await start({ ghostName: "G", ghostWp: 5, ghostEss: 1 }, actor, null);
    rollQueue.push(0, 2);
    await act(app, "rollRound");
    await act(app, "conclude");
    const data = foundry.applications.handlebars.renderTemplate.mock.calls.at(-1)[1];
    expect(data.outcome).toBe("ghost");
    expect(data.spellName).toBe("");
    expect(data.outcomeText).toContain("EX2E.GhostSummonResultFailed");
    expect(data.outcomeText).toContain("Mage");
    expect(ChatMessage.create).toHaveBeenCalledTimes(1);
  });
});
