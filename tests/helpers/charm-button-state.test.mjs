import { describe, it, expect } from "vitest";
import { computeCharmButtonState as s } from "../../module/helpers/charm-button-state.mjs";

const cost = (motes, extra = {}) => ({ motes, moteVar: null, surcharge: null, ...extra });

describe("computeCharmButtonState kinds", () => {
  it("toggle for a sustained charm, off", () => {
    const r = s({ duration: "oneScene", active: false });
    expect(r.kind).toBe("toggle");
    expect(r.active).toBe(false);
    expect(r.locked).toBe(false);
  });
  it("toggle on", () => {
    expect(s({ duration: "oneScene", active: true }).active).toBe(true);
  });
  it("instant", () => {
    expect(s({ duration: "instant" }).kind).toBe("instant");
  });
  it("stackable keyword on a sustained charm", () => {
    expect(s({ duration: "oneScene", keywords: ["Stackable"], active: true }).kind).toBe("stackable");
  });
  it("Stackable on an instant charm stays instant", () => {
    expect(s({ duration: "instant", keywords: ["Stackable"] }).kind).toBe("instant");
  });
  it("permanent duration has no button", () => {
    expect(s({ duration: "permanent" }).kind).toBe("permanent");
  });
  it("permanent submodule charmType has no button", () => {
    expect(s({ duration: "oneScene", charmType: "permanent", isSubmodule: true }).kind).toBe("permanent");
  });
});

describe("locked submodules", () => {
  it("locked when not effectively active", () => {
    const r = s({ duration: "oneScene", isSubmodule: true, effectivelyActive: false });
    expect(r.locked).toBe(true);
    expect(r.lockReason).toBe("submoduleInactive");
  });
  it("reason names a missing parent install", () => {
    const r = s({ duration: "oneScene", isSubmodule: true, effectivelyActive: false, parentInstalled: false });
    expect(r.lockReason).toBe("parentNotInstalled");
  });
  it("not locked when effectively active", () => {
    expect(s({ duration: "oneScene", isSubmodule: true, effectivelyActive: true }).locked).toBe(false);
  });
  it("an active submodule can still be turned off", () => {
    expect(s({ duration: "oneScene", isSubmodule: true, effectivelyActive: false, active: true }).locked).toBe(false);
  });
});

describe("cannot afford", () => {
  it("reports the missing motes", () => {
    const r = s({ duration: "instant", cost: cost(5), availableMotes: 3 });
    expect(r.cannotAfford).toBe(true);
    expect(r.missing).toBe(2);
  });
  it("affordable at exact amount", () => {
    expect(s({ duration: "instant", cost: cost(3), availableMotes: 3 }).cannotAfford).toBe(false);
  });
  it("skips unknown pools", () => {
    expect(s({ duration: "instant", cost: cost(9), availableMotes: null }).cannotAfford).toBe(false);
  });
  it("skips variable and surcharge costs", () => {
    expect(s({ duration: "instant", cost: cost(1, { moteVar: { type: "perUnit" } }), availableMotes: 0 }).cannotAfford).toBe(false);
    expect(s({ duration: "instant", cost: cost(1, { surcharge: [] }), availableMotes: 0 }).cannotAfford).toBe(false);
  });
  it("an active toggle can be turned off for free", () => {
    expect(s({ duration: "oneScene", active: true, cost: cost(9), availableMotes: 0 }).cannotAfford).toBe(false);
  });
  it("a stackable charm still checks cost when active", () => {
    expect(s({ duration: "oneScene", keywords: ["Stackable"], active: true, cost: cost(4), availableMotes: 1 }).cannotAfford).toBe(true);
  });
});

describe("blocked", () => {
  it("Action-Only outside the actor's turn in combat", () => {
    const r = s({ duration: "instant", keywords: ["Action-Only"], inCombat: true, isActorsTurn: false });
    expect(r.blocked).toBe(true);
    expect(r.blockReason).toBe("actionOnly");
  });
  it("Action-Only is fine out of combat or on own turn", () => {
    expect(s({ duration: "instant", keywords: ["Action-Only"], inCombat: false }).blocked).toBe(false);
    expect(s({ duration: "instant", keywords: ["Action-Only"], inCombat: true, isActorsTurn: true }).blocked).toBe(false);
  });
  it("ShapedOnly needs the shaped status", () => {
    expect(s({ duration: "instant", keywords: ["ShapedOnly"], shaped: false }).blockReason).toBe("shapedOnly");
    expect(s({ duration: "instant", keywords: ["ShapedOnly"], shaped: true }).blocked).toBe(false);
  });
  it("Axiomatic blocks creatures of Void", () => {
    expect(s({ duration: "instant", keywords: ["Axiomatic"], voidCreature: true }).blockReason).toBe("axiomatic");
  });
  it("training, incompatible, breeding", () => {
    expect(s({ duration: "instant", inTraining: true }).blockReason).toBe("training");
    expect(s({ duration: "instant", incompatibleOwned: true }).blockReason).toBe("incompatible");
    expect(s({ duration: "instant", minBreeding: 3, breeding: 1 }).blockReason).toBe("breeding");
    expect(s({ duration: "instant", minBreeding: 3, breeding: 3 }).blocked).toBe(false);
  });
  it("turning off is never blocked", () => {
    expect(s({ duration: "oneScene", active: true, keywords: ["Action-Only"], inCombat: true, isActorsTurn: false }).blocked).toBe(false);
  });
});

describe("committed totals", () => {
  const committed = { personal: 2, peripheral: 3 };
  it("sums while active", () => {
    const r = s({ duration: "oneScene", active: true, committed });
    expect(r.committedTotal).toBe(5);
    expect(r.committedPersonal).toBe(2);
    expect(r.committedPeripheral).toBe(3);
  });
  it("zero while inactive", () => {
    expect(s({ duration: "oneScene", active: false, committed }).committedTotal).toBe(0);
  });
  it("zero with no flag", () => {
    expect(s({ duration: "oneScene", active: true }).committedTotal).toBe(0);
  });
});

describe("permanent", () => {
  it("never locks, blocks or flags afford", () => {
    const r = s({ duration: "permanent", isSubmodule: true, effectivelyActive: false, cost: cost(9), availableMotes: 0, inTraining: true });
    expect(r).toMatchObject({ kind: "permanent", locked: false, blocked: false, cannotAfford: false });
  });
});

import { presentCharmButtonState as present } from "../../module/helpers/charm-button-state.mjs";

describe("presentCharmButtonState", () => {
  const i18n = {
    localize: (k) => k,
    format: (k, d) => `${k}:${JSON.stringify(d)}`
  };
  const p = (input) => present(s(input), i18n);

  it("toggle icons and tooltips", () => {
    expect(p({ duration: "oneScene" })).toMatchObject({ icon: "fa-regular fa-circle", tooltip: "EX2E.ActivateCharm", ariaDisabled: false });
    expect(p({ duration: "oneScene", active: true })).toMatchObject({ icon: "fa-solid fa-fire", tooltip: "EX2E.DeactivateCharm" });
  });
  it("instant, stackable, permanent icons", () => {
    expect(p({ duration: "instant" }).icon).toBe("fa-solid fa-wand-sparkles");
    expect(p({ duration: "oneScene", keywords: ["Stackable"] }).icon).toBe("fa-solid fa-layer-group");
    expect(p({ duration: "permanent" }).icon).toBe("fa-solid fa-infinity");
  });
  it("locked uses the lock icon and the reason text", () => {
    const r = p({ duration: "oneScene", isSubmodule: true, effectivelyActive: false, parentInstalled: false });
    expect(r.icon).toBe("fa-solid fa-lock");
    expect(r.tooltip).toBe("EX2E.SubmoduleParentNotInstalled");
    expect(r.ariaDisabled).toBe(false);
  });
  it("cannot afford keeps the off icon, sets aria-disabled and names the missing amount", () => {
    const r = p({ duration: "oneScene", cost: cost(5), availableMotes: 2 });
    expect(r.icon).toBe("fa-regular fa-circle");
    expect(r.ariaDisabled).toBe(true);
    expect(r.tooltip).toContain('"missing":3');
  });
  it("blocked tooltip names the reason", () => {
    const r = p({ duration: "instant", inTraining: true });
    expect(r.tooltip).toBe("EX2E.CharmBtnBlockedTraining");
    expect(r.ariaDisabled).toBe(true);
  });
  it("commit tooltip only with committed motes", () => {
    expect(p({ duration: "oneScene", active: true }).commitTooltip).toBe("");
    expect(p({ duration: "oneScene", active: true, committed: { personal: 1, peripheral: 2 } }).commitTooltip)
      .toContain('"personal":1');
  });
});
