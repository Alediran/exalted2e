import { describe, it, expect } from "vitest";
import {
  commitsMotes, commitmentFromBreakdown, addCommitment, subtractCommitment, sumCharmCommitments
} from "../../module/helpers/charm-commitment.mjs";

describe("commitsMotes", () => {
  it.each(["oneScene", "oneDay", "oneWeek", "oneMonth", "oneSeason", "indefinite", "untilReleased", "untilCalibration"])(
    "%s commits", (d) => expect(commitsMotes(d)).toBe(true));
  it.each(["instant", "permanent", "untilNextAction", "oneAction", "twoActions", "threeActions", "formula", "", undefined])(
    "%s does not commit", (d) => expect(commitsMotes(d)).toBe(false));
  it("the [committed] marker commits on any duration", () => {
    expect(commitsMotes("instant", { marker: true })).toBe(true);
    expect(commitsMotes("oneAction", { marker: true })).toBe(true);
  });
});

describe("commitmentFromBreakdown", () => {
  it("maps each pool to what came from it", () => {
    expect(commitmentFromBreakdown({ fromPrimary: 3, fromSecondary: 1, primaryPool: "peripheral", secondaryPool: "personal" }))
      .toEqual({ personal: 1, peripheral: 3 });
  });
  it("ignores NPC and missing breakdowns", () => {
    expect(commitmentFromBreakdown(null)).toEqual({ personal: 0, peripheral: 0 });
    expect(commitmentFromBreakdown({ fromPrimary: 4, fromSecondary: 0, primaryPool: "motes", secondaryPool: "motes" }))
      .toEqual({ personal: 0, peripheral: 0 });
  });
});

describe("add and subtract", () => {
  it("adds per pool", () => {
    expect(addCommitment({ personal: 1, peripheral: 2 }, { personal: 2, peripheral: 0 })).toEqual({ personal: 3, peripheral: 2 });
    expect(addCommitment(undefined, { personal: 2 })).toEqual({ personal: 2, peripheral: 0 });
  });
  it("subtracts and never goes below zero", () => {
    expect(subtractCommitment({ personal: 3, peripheral: 2 }, { personal: 1, peripheral: 5 })).toEqual({ personal: 2, peripheral: 0 });
  });
});

describe("sumCharmCommitments", () => {
  const charm = (active, c, type = "charm") => ({ type, system: { active }, flags: { exalted2e: { committedMotes: c } } });
  it("sums only active charms with the flag", () => {
    const items = [
      charm(true,  { personal: 0, peripheral: 4 }),
      charm(true,  { personal: 2, peripheral: 1 }),
      charm(false, { personal: 9, peripheral: 9 }),
      charm(true,  undefined),
      charm(true,  { personal: 5, peripheral: 5 }, "weapon")
    ];
    expect(sumCharmCommitments(items)).toEqual({ personal: 2, peripheral: 5 });
  });
  it("works on an empty list", () => {
    expect(sumCharmCommitments([])).toEqual({ personal: 0, peripheral: 0 });
  });
});

import { planCommitmentOnActivate, planCommitmentOnReverse, commitmentFlagUpdate } from "../../module/helpers/charm-commitment.mjs";

describe("planCommitmentOnActivate", () => {
  const bd = { fromPrimary: 3, fromSecondary: 1, primaryPool: "peripheral", secondaryPool: "personal" };
  it("sets the flag and records the amount when a long charm turns on", () => {
    const p = planCommitmentOnActivate({ duration: "oneScene", breakdown: bd });
    expect(p).toEqual({ op: "set", value: { personal: 1, peripheral: 3 }, committed: { personal: 1, peripheral: 3 }, released: null });
  });
  it("does nothing for an instant or short charm", () => {
    expect(planCommitmentOnActivate({ duration: "oneAction", breakdown: bd }).op).toBe("none");
  });
  it("does nothing when no motes were spent", () => {
    expect(planCommitmentOnActivate({ duration: "oneScene", breakdown: null }).op).toBe("none");
  });
  it("the marker commits a short toggle charm", () => {
    expect(planCommitmentOnActivate({ duration: "oneAction", breakdown: bd, marker: true }).op).toBe("set");
  });
  it("turning off clears the flag and remembers what was released", () => {
    const cur = { personal: 0, peripheral: 4 };
    expect(planCommitmentOnActivate({ duration: "oneScene", turningOff: true, current: cur }))
      .toEqual({ op: "clear", value: null, committed: null, released: cur });
  });
  it("a second stack adds to the first; a first stack replaces stale data", () => {
    const stale = { personal: 0, peripheral: 9 };
    const again = planCommitmentOnActivate({ duration: "oneScene", breakdown: bd, stackable: true, wasActive: true, current: { personal: 0, peripheral: 2 } });
    expect(again.value).toEqual({ personal: 1, peripheral: 5 });
    expect(again.committed).toEqual({ personal: 1, peripheral: 3 });
    const first = planCommitmentOnActivate({ duration: "oneScene", breakdown: bd, stackable: true, wasActive: false, current: stale });
    expect(first.value).toEqual({ personal: 1, peripheral: 3 });
  });
});

describe("planCommitmentOnReverse", () => {
  it("undoing a toggle-on clears the flag", () => {
    expect(planCommitmentOnReverse({ ledger: { toggledOn: true, committed: { personal: 0, peripheral: 4 } }, current: { personal: 0, peripheral: 4 } }).op).toBe("clear");
  });
  it("undoing one stack removes only that stack", () => {
    const p = planCommitmentOnReverse({ ledger: { stackedOn: true, committed: { personal: 0, peripheral: 3 } }, current: { personal: 0, peripheral: 7 }, stacksLeft: 1 });
    expect(p).toEqual({ op: "set", value: { personal: 0, peripheral: 4 } });
  });
  it("undoing the last stack clears", () => {
    const p = planCommitmentOnReverse({ ledger: { stackedOn: true, committed: { personal: 0, peripheral: 3 } }, current: { personal: 0, peripheral: 3 }, stacksLeft: 0 });
    expect(p.op).toBe("clear");
  });
  it("undoing a toggle-off restores what was released", () => {
    const p = planCommitmentOnReverse({ ledger: { toggledOff: true, releasedCommitted: { personal: 0, peripheral: 4 } }, current: null });
    expect(p).toEqual({ op: "set", value: { personal: 0, peripheral: 4 } });
  });
  it("does nothing for a ledger with no commitment", () => {
    expect(planCommitmentOnReverse({ ledger: {}, current: null }).op).toBe("none");
  });
});

describe("commitmentFlagUpdate", () => {
  it("builds item.update paths", () => {
    expect(commitmentFlagUpdate({ op: "set", value: { personal: 1, peripheral: 2 } })).toEqual({ "flags.exalted2e.committedMotes": { personal: 1, peripheral: 2 } });
    expect(commitmentFlagUpdate({ op: "clear" })).toEqual({ "flags.exalted2e.-=committedMotes": null });
    expect(commitmentFlagUpdate({ op: "none" })).toEqual({});
  });
});

import { withMasteryCommitment } from "../../module/helpers/charm-commitment.mjs";

describe("withMasteryCommitment", () => {
  it("adds the mastery amount to the peripheral commitment", () => {
    expect(withMasteryCommitment({ personal: 0, peripheral: 2 }, 3)).toEqual({ personal: 0, peripheral: 5 });
  });
  it("works when the charm flag is empty", () => {
    expect(withMasteryCommitment(null, 4)).toEqual({ personal: 0, peripheral: 4 });
    expect(withMasteryCommitment({ personal: 0, peripheral: 2 }, 3, "personal")).toEqual({ personal: 3, peripheral: 2 });
  });
  it("returns the flag unchanged without a commitment", () => {
    const f = { personal: 1, peripheral: 2 };
    expect(withMasteryCommitment(f, 0)).toBe(f);
    expect(withMasteryCommitment(null, undefined)).toBeNull();
  });
});
