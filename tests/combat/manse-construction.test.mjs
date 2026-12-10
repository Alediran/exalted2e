import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

const rollResults = [];
const rollerCalls = [];
vi.mock("../../module/rolls/exalted-roll.mjs", () => ({
  ExaltedRoll: class {
    constructor(opts) { rollerCalls.push(opts); }
    async evaluate() {
      const r = rollResults.shift() ?? {};
      return { successes: 0, botch: false, toMessage: async () => {}, present: async () => {}, ...r };
    }
  },
}));

const { rollManseCapping, rollDesignPower, applyManseDamage, rollManseRepair } =
  await import("../../module/combat/manse-construction.mjs");

const render = () => foundry.applications.handlebars.renderTemplate;
const lastCtx = () => render().mock.calls.at(-1)[1];

function makeManse({ owner = true, rating = 2, powers = [], system = {}, lore = 4, occult = 4, int = 3, per = 2 } = {}) {
  const actor = owner ? {
    name: "Lyta",
    system: {
      attributes: { perception: { value: per }, intelligence: { value: int } },
      abilities:  { lore: { value: lore }, occult: { value: occult } },
    },
    items: { get: id => (id === "bg1" ? { system: { value: rating } } : undefined) },
  } : null;
  return {
    name: "Jade Spire",
    parent: actor,
    system: { backgroundId: "bg1", powers, powerFailures: 0, damage: 0, fragility: 0, maintenance: 0, ...system },
    update: vi.fn().mockResolvedValue(),
  };
}

beforeEach(() => {
  rollResults.length = 0;
  rollerCalls.length = 0;
  render().mockClear();
  ChatMessage.create.mockClear();
  ui.notifications.warn.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

describe("rollManseCapping", () => {
  it("warns and rolls nothing when the manse has no owner", async () => {
    await rollManseCapping(makeManse({ owner: false }));
    expect(ui.notifications.warn).toHaveBeenCalledWith("EX2E.ManseNoOwner");
    expect(rollerCalls).toHaveLength(0);
    expect(ChatMessage.create).not.toHaveBeenCalled();
  });

  it("rolls Perception + Lore and marks the manse capped on a success", async () => {
    const manse = makeManse({ per: 3, lore: 2 });
    rollResults.push({ successes: 1 });
    await rollManseCapping(manse);
    expect(rollerCalls[0]).toMatchObject({ pool: 5, actorName: "Lyta", flavor: "EX2E.ManseCappingFlavor" });
    expect(manse.update).toHaveBeenCalledWith({ "system.capped": true });
    expect(lastCtx()).toMatchObject({ title: "EX2E.ManseCappingTitle", lines: ["EX2E.ManseCapped"], warning: "" });
  });

  it("reports failure without capping when there are no successes", async () => {
    const manse = makeManse();
    rollResults.push({ successes: 0 });
    await rollManseCapping(manse);
    expect(manse.update).not.toHaveBeenCalled();
    expect(lastCtx().lines).toEqual(["EX2E.ManseCappingFailed"]);
  });

  it("warns about Essence buildup on a botch and does not cap", async () => {
    const manse = makeManse();
    rollResults.push({ botch: true, successes: 0 });
    await rollManseCapping(manse);
    expect(manse.update).not.toHaveBeenCalled();
    expect(lastCtx()).toMatchObject({ lines: [], warning: "EX2E.ManseCappingBotch" });
  });

  it("uses a minimum pool of 1", async () => {
    await rollManseCapping(makeManse({ per: 0, lore: 0 }));
    expect(rollerCalls[0].pool).toBe(1);
  });
});

describe("rollDesignPower", () => {
  const powers = [{ name: "Warding", cost: 2, status: "pending" }];

  it("warns when there is no owner", async () => {
    await rollDesignPower(makeManse({ owner: false, powers }), 0);
    expect(ui.notifications.warn).toHaveBeenCalledWith("EX2E.ManseNoOwner");
  });

  it("does nothing for an unknown power index", async () => {
    const manse = makeManse({ powers });
    await rollDesignPower(manse, 5);
    expect(rollerCalls).toHaveLength(0);
    expect(manse.update).not.toHaveBeenCalled();
  });

  it("refuses when Lore or Occult is below cost + 2", async () => {
    const manse = makeManse({ powers, lore: 3, occult: 4 });
    await rollDesignPower(manse, 0);
    expect(ui.notifications.warn).toHaveBeenCalledWith(expect.stringContaining("EX2E.MansePowerDesignPrereq"));
    expect(ui.notifications.warn.mock.calls[0][0]).toContain('"n":4');
    expect(rollerCalls).toHaveLength(0);
    expect(manse.update).not.toHaveBeenCalled();
  });

  it("rolls Int + the lower of Occult/Lore; success at cost + 3 marks the power designed", async () => {
    const manse = makeManse({ powers, int: 3, lore: 6, occult: 4 });
    rollResults.push({ successes: 5 });
    await rollDesignPower(manse, 0);
    expect(rollerCalls[0].pool).toBe(7);
    expect(rollerCalls[0].flavor).toContain("Warding");
    const [{ "system.powers": next }] = manse.update.mock.calls[0];
    expect(next[0].status).toBe("designed");
    // original data is not mutated (clone)
    expect(powers[0].status).toBe("pending");
    expect(lastCtx().lines).toEqual(["EX2E.MansePowerDesignSuccess"]);
    expect(lastCtx().title).toContain("Warding");
  });

  it("leaves the power pending when successes fall short of cost + 3", async () => {
    const manse = makeManse({ powers });
    rollResults.push({ successes: 4 });
    await rollDesignPower(manse, 0);
    expect(manse.update.mock.calls[0][0]["system.powers"][0].status).toBe("pending");
    expect(lastCtx().lines).toEqual(["EX2E.MansePowerDesignFail"]);
  });

  it("damages the power on a botch", async () => {
    const manse = makeManse({ powers });
    rollResults.push({ botch: true });
    await rollDesignPower(manse, 0);
    expect(manse.update.mock.calls[0][0]["system.powers"][0].status).toBe("damaged");
    expect(lastCtx().lines).toEqual(["EX2E.MansePowerDesignBotch"]);
  });

  it("treats a manse with no powers array as having no power at that index", async () => {
    const manse = makeManse({ system: { powers: undefined } });
    await rollDesignPower(manse, 0);
    expect(rollerCalls).toHaveLength(0);
  });
});

describe("applyManseDamage", () => {
  function stubRoll(total) {
    const spy = vi.fn();
    vi.stubGlobal("Roll", class { constructor(f) { spy(f); } async evaluate() { return { total }; } });
    return spy;
  }

  it("records accumulated damage below the threshold with no failure cards", async () => {
    const manse = makeManse({ rating: 2 });
    await applyManseDamage(manse, 10);
    expect(manse.update).toHaveBeenCalledWith({ "system.damage": 10, "system.powerFailures": 0 });
    expect(render()).not.toHaveBeenCalled();
  });

  it("uses a rating of 0 when the background cannot be found", async () => {
    const manse = makeManse({ system: { backgroundId: "missing" } });
    await applyManseDamage(manse, 5);
    expect(manse.update).toHaveBeenCalledWith({ "system.damage": 5, "system.powerFailures": 0 });
  });

  it("posts a Power Failure card with the reduced rating, and flags Essence buildup when maintenance cancels the die", async () => {
    const spy = stubRoll(1);
    const manse = makeManse({ rating: 2, system: { maintenance: 1 } });
    await applyManseDamage(manse, 40);
    expect(spy).toHaveBeenCalledWith("1d10");
    expect(manse.update).toHaveBeenCalledWith({ "system.damage": 0, "system.powerFailures": 1 });
    expect(render()).toHaveBeenCalledTimes(1);
    expect(lastCtx().title).toBe("EX2E.MansePowerFailureTitle");
    expect(lastCtx().lines[0]).toContain('"rating":1');
    expect(lastCtx().lines[1]).toBe("EX2E.MansePowerFailureHearthstone");
    expect(lastCtx().warning).toBe("EX2E.ManseEssenceBuildup");
  });

  it("maintenance offsets the buildup die: no warning when die - maintenance >= 1", async () => {
    stubRoll(2);
    const manse = makeManse({ rating: 2, system: { maintenance: 1 } });
    await applyManseDamage(manse, 40);
    expect(lastCtx().warning).toBe("");
  });

  it("buildup triggers when maintenance cancels the die", async () => {
    stubRoll(2);
    const manse = makeManse({ rating: 2, system: { maintenance: 2 } });
    await applyManseDamage(manse, 40);
    expect(lastCtx().warning).toBe("EX2E.ManseEssenceBuildup");
  });

  it("cascades failures to destruction and posts the destroyed card", async () => {
    stubRoll(10);
    const manse = makeManse({ rating: 2 });
    await applyManseDamage(manse, 60);
    expect(manse.update).toHaveBeenCalledWith({ "system.damage": 0, "system.powerFailures": 2 });
    const titles = render().mock.calls.map(c => c[1].title);
    expect(titles).toEqual(["EX2E.MansePowerFailureTitle", "EX2E.MansePowerFailureTitle", "EX2E.ManseDestroyedTitle"]);
    const destroyed = lastCtx();
    expect(destroyed.lines).toEqual(["EX2E.ManseDestroyed"]);
    expect(destroyed.warning).toBe("EX2E.ManseEssenceBuildup");
    // second failure reports effective rating 0
    expect(render().mock.calls[1][1].lines[0]).toContain('"rating":0');
  });
});

describe("rollManseRepair", () => {
  it("warns when there is no owner", async () => {
    await rollManseRepair(makeManse({ owner: false }));
    expect(ui.notifications.warn).toHaveBeenCalledWith("EX2E.ManseNoOwner");
  });

  it("warns when the manse has no Power Failures to repair", async () => {
    const manse = makeManse({ system: { powerFailures: 0 } });
    await rollManseRepair(manse);
    expect(ui.notifications.warn).toHaveBeenCalledWith("EX2E.ManseNoFailures");
    expect(rollerCalls).toHaveLength(0);
  });

  it("restores one level on 3+ successes", async () => {
    const manse = makeManse({ system: { powerFailures: 2 }, int: 3, lore: 5, occult: 2 });
    rollResults.push({ successes: 3 });
    await rollManseRepair(manse);
    expect(rollerCalls[0]).toMatchObject({ pool: 5, flavor: "EX2E.ManseRepairFlavor" });
    expect(manse.update).toHaveBeenCalledWith({ "system.powerFailures": 1 });
    expect(lastCtx()).toMatchObject({ title: "EX2E.ManseRepairTitle", lines: ["EX2E.ManseRepairSuccess"] });
  });

  it("changes nothing on fewer than 3 successes", async () => {
    const manse = makeManse({ system: { powerFailures: 1 } });
    rollResults.push({ successes: 2 });
    await rollManseRepair(manse);
    expect(manse.update).not.toHaveBeenCalled();
    expect(lastCtx().lines).toEqual(["EX2E.ManseRepairFail"]);
  });
});
