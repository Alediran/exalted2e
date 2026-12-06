import { describe, it, expect } from "vitest";
import { evaluateCharmPrereqs, areCharmPrereqsMet, describeGroup, describeAllPrereqs, meetsMinAbility } from "../../module/helpers/charm-prereqs.mjs";

const charm = (id, name, system = {}) => ({ id, name, type: "charm", system });
const host = (alts, system = {}, extra = {}) => ({ id: "host", name: "Host", type: "charm", system: { ability: "melee", prereqGroups: [{ alternatives: alts }], ...system }, ...extra });
const actorOf = (items, system = {}) => ({ items, system });
const ok = (h, a) => evaluateCharmPrereqs(h, a)[0].satisfied;

describe("charm alternative: charmUid", () => {
  it("matches mergedIds as well as charmUid", () => {
    const a = actorOf([charm("c1", "Foo", { charmUid: "u-new", mergedIds: ["u-old"] })]);
    expect(ok(host([{ type: "charm", charmUid: "u-old" }]), a)).toBe(true);
    expect(ok(host([{ type: "charm", charmUid: "zzz" }]), a)).toBe(false);
  });
  it("uid match does not fall back to name", () => {
    const a = actorOf([charm("c1", "Foo", { charmUid: "u1" })]);
    expect(ok(host([{ type: "charm", charmUid: "other", charmName: "Foo" }]), a)).toBe(false);
  });
  it("blank charmName with no uid is never satisfied", () => {
    expect(ok(host([{ type: "charm", charmName: "  " }]), actorOf([charm("c1", "")]))).toBe(false);
  });
});

describe("Alchemical Augmentation sentinel", () => {
  const alt = { type: "charm", charmName: "Any Strength Augmentation" };
  const h = host([alt], { ability: "strength" });
  it("satisfied by an alchemical excellency-tier charm for the same attribute", () => {
    const a = actorOf([charm("c1", "Whatever", { exaltType: "alchemical", ability: "Strength", excellency: "first" })]);
    expect(ok(h, a)).toBe(true);
  });
  it("satisfied by a fourth/fifth/sixth augmentation by name", () => {
    const a = actorOf([charm("c1", "Fourth Strength Augmentation", { exaltType: "alchemical", ability: "strength" })]);
    expect(ok(h, a)).toBe(true);
  });
  it("rejects wrong exalt type, wrong attribute, or non-augmentation names", () => {
    expect(ok(h, actorOf([charm("c1", "X", { exaltType: "solar", ability: "strength", excellency: "first" })]))).toBe(false);
    expect(ok(h, actorOf([charm("c1", "X", { exaltType: "alchemical", ability: "dexterity", excellency: "first" })]))).toBe(false);
    expect(ok(h, actorOf([charm("c1", "Plain Charm", { exaltType: "alchemical", ability: "strength" })]))).toBe(false);
  });
  it("rejects when host has no ability", () => {
    expect(ok(host([alt], { ability: "" }), actorOf([charm("c1", "X", { exaltType: "alchemical", excellency: "first" })]))).toBe(false);
  });
});

describe("anyExcellency / anyCharmOfAbility", () => {
  const exc = (id, ability, tier = "first") => charm(id, `E${id}`, { ability, excellency: tier });
  it("minCount requires that many matching excellencies", () => {
    const a = actorOf([exc("1", "melee"), exc("2", "melee", "second")]);
    expect(ok(host([{ type: "anyExcellency", minCount: 2 }]), a)).toBe(true);
    expect(ok(host([{ type: "anyExcellency", minCount: 3 }]), a)).toBe(false);
  });
  it("abilityKey override beats host ability; no ability at all is false", () => {
    const a = actorOf([exc("1", "archery")]);
    expect(ok(host([{ type: "anyExcellency", abilityKey: "Archery" }]), a)).toBe(true);
    expect(ok(host([{ type: "anyExcellency" }], { ability: "" }), a)).toBe(false);
  });
  it("anyCharmOfAbility matches owned charms by ability, blank key false", () => {
    const a = actorOf([charm("1", "X", { ability: "Lore" })]);
    expect(ok(host([{ type: "anyCharmOfAbility", abilityKey: "lore" }]), a)).toBe(true);
    expect(ok(host([{ type: "anyCharmOfAbility", abilityKey: "war" }]), a)).toBe(false);
    expect(ok(host([{ type: "anyCharmOfAbility", abilityKey: "" }]), a)).toBe(false);
  });
});

describe("virtue / essence / ability / background alternatives", () => {
  it("virtue uses dotRating, blank key false, default min 1", () => {
    const a = actorOf([], { virtues: { valor: { dotRating: 3 } } });
    expect(ok(host([{ type: "virtue", virtueKey: "Valor", virtueMin: 3 }]), a)).toBe(true);
    expect(ok(host([{ type: "virtue", virtueKey: "valor", virtueMin: 4 }]), a)).toBe(false);
    expect(ok(host([{ type: "virtue", virtueKey: "" }]), a)).toBe(false);
    expect(ok(host([{ type: "virtue", virtueKey: "valor" }]), a)).toBe(true);
  });
  it("falls back to host.actor for system data (essence, virtue, ability, background)", () => {
    const owner = { items: [{ type: "background", name: "Backing", system: { value: 2 } }], system: { essence: { value: 3 }, virtues: { valor: { dotRating: 2 } }, abilities: { melee: { value: 4 } } } };
    const mk = (alt) => host([alt], {}, { actor: owner });
    const bare = { items: [], system: undefined };
    expect(evaluateCharmPrereqs(mk({ type: "essence", essenceMin: 3 }), { items: [] })[0].satisfied).toBe(true);
    expect(evaluateCharmPrereqs(mk({ type: "virtue", virtueKey: "valor", virtueMin: 2 }), bare)[0].satisfied).toBe(true);
    expect(evaluateCharmPrereqs(mk({ type: "ability", abilityKey: "melee", abilityMin: 4 }), bare)[0].satisfied).toBe(true);
    expect(evaluateCharmPrereqs(mk({ type: "background", backgroundName: "backing", backgroundMin: 2 }), { items: owner.items, system: undefined })[0].satisfied).toBe(true);
  });
  it("no system data at all -> ability/essence/virtue false; background false without any actor", () => {
    const bare = { items: [] };
    expect(ok(host([{ type: "ability", abilityKey: "melee" }]), bare)).toBe(false);
    expect(ok(host([{ type: "essence", essenceMin: 1 }]), bare)).toBe(false);
    expect(ok(host([{ type: "virtue", virtueKey: "valor" }]), bare)).toBe(false);
    expect(ok(host([{ type: "ability", abilityKey: "" }]), actorOf([]))).toBe(false);
    expect(ok(host([{ type: "background", backgroundName: "" }]), actorOf([]))).toBe(false);
  });
  it("unknown alternative type is unsatisfied", () => {
    expect(ok(host([{ type: "mystery" }]), actorOf([]))).toBe(false);
  });
});

describe("meetsMinAbility / areCharmPrereqsMet extra", () => {
  it("abilities bucket and unknown ability", () => {
    const a = actorOf([], { attributes: {}, abilities: { melee: { value: 2 } } });
    expect(meetsMinAbility({ system: { minAbility: 3, ability: "melee" } }, a)).toBe(false);
    expect(meetsMinAbility({ system: { minAbility: 2, ability: "melee" } }, a)).toBe(true);
  });
  it("Chimera knack with null actor is blocked", () => {
    expect(areCharmPrereqsMet({ type: "knack", system: { isChimera: true } }, null)).toBe(false);
  });
  it("overall: all groups must be satisfied", () => {
    const h = { id: "h", type: "charm", system: { ability: "melee", prereqGroups: [
      { alternatives: [{ type: "essence", essenceMin: 2 }] },
      { alternatives: [{ type: "essence", essenceMin: 5 }, { type: "essence", essenceMin: 3 }] }
    ] } };
    expect(areCharmPrereqsMet(h, actorOf([], { essence: { value: 3 } }))).toBe(true);
    expect(areCharmPrereqsMet(h, actorOf([], { essence: { value: 2 } }))).toBe(false);
  });
});

describe("labels", () => {
  it("describes every alternative type", () => {
    expect(describeGroup({ alternatives: [{ type: "anyExcellency", minCount: 2, abilityKey: "melee" }] })).toContain("PrereqAnyNExcellencies");
    expect(describeGroup({ alternatives: [{ type: "anyExcellency" }] })).toBe("EX2E.PrereqAnyExcellency");
    expect(describeGroup({ alternatives: [{ type: "anyCharmOfAbility", abilityKey: "lore" }] })).toContain("PrereqAnyCharmOfAbility");
    expect(describeGroup({ alternatives: [{ type: "anyCharmOfAbility", abilityKey: "" }] })).toBe("");
    expect(describeGroup({ alternatives: [{ type: "virtue", virtueKey: "valor", virtueMin: 3 }] })).toBe("Valor 3+");
    expect(describeGroup({ alternatives: [{ type: "virtue", virtueKey: "" }] })).toBe("");
    expect(describeGroup({ alternatives: [{ type: "essence", essenceMin: 4 }] })).toBe("EX2E.Essence 4+");
    expect(describeGroup({ alternatives: [{ type: "ability", abilityKey: "melee", abilityMin: 2 }] })).toBe("Melee 2+");
    expect(describeGroup({ alternatives: [{ type: "ability", abilityKey: "" }] })).toBe("");
    expect(describeGroup({ alternatives: [{ type: "background", backgroundName: "Manse", backgroundMin: 3 }] })).toBe("Manse 3+");
    expect(describeGroup({ alternatives: [{ type: "background", backgroundName: "" }] })).toBe("");
  });
  it("joins OR alternatives, de-duplicates, and handles empty groups", () => {
    expect(describeGroup({ alternatives: [{ type: "charm", charmName: "A" }, { type: "charm", charmName: "B" }, { type: "charm", charmName: "A" }] })).toBe("A EX2E.PrereqOr B");
    expect(describeGroup({ alternatives: [] })).toBe("");
    expect(describeGroup(null)).toBe("");
  });
  it("resolves a charm label from the actor's current charm name by uid", () => {
    const a = actorOf([charm("1", "Renamed", { charmUid: "u1" })]);
    expect(describeGroup({ alternatives: [{ type: "charm", charmUid: "u1", charmName: "Old" }] }, a)).toBe("Renamed");
    expect(describeGroup({ alternatives: [{ type: "charm", charmUid: "nope", charmName: "Old" }] }, a)).toBe("Old");
  });
  it("describeAllPrereqs flattens groups and falls back to charm.actor", () => {
    const h = { system: { prereqGroups: [
      { alternatives: [{ type: "charm", charmUid: "u1", charmName: "Old" }] },
      { alternatives: [] },
      { alternatives: [{ type: "essence", essenceMin: 2 }] }
    ] }, actor: actorOf([charm("1", "Renamed", { charmUid: "u1" })]) };
    expect(describeAllPrereqs(h)).toBe("Renamed, EX2E.Essence 2+");
    expect(describeAllPrereqs({ system: {} })).toBe("");
  });
});
