import { vi, describe, it, expect, afterEach } from "vitest";
import { computeXpCost, priceAlchemicalCharmSlot } from "../../module/helpers/xp-costs.mjs";

const actor = (over = {}) => ({ system: { exaltType: "solar", caste: "dawn", attributes: {}, abilities: {}, ...over } });
const field = (path, oldValue, newValue) => ({ kind: "field", path, oldValue, newValue });
const charm = (system = {}) => ({ kind: "item", item: { type: "charm", name: "C", system } });
const price = (a, c) => computeXpCost(a, c);

afterEach(() => vi.restoreAllMocks());

describe("computeXpCost error handling", () => {
  it("returns 0/unconfident and logs when pricing throws", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const item = { type: "charm", name: "Boom", get system() { throw new Error("bad"); } };
    const r = price(actor(), { kind: "item", item });
    expect(r).toEqual({ xp: 0, confident: false, description: "charm: Boom" });
    expect(err).toHaveBeenCalled();
  });
  it("falls back to default costs when the setting read throws", () => {
    vi.spyOn(game.settings, "get").mockImplementation(() => { throw new Error("unregistered"); });
    const r = price(actor(), field("system.attributes.strength.value", 2, 3));
    expect(r.xp).toBe(8);
  });
  it("returns zero for an unrecognised field path", () => {
    expect(price(actor(), field("system.nothing", 1, 2))).toMatchObject({ xp: 0, confident: false });
  });
});

describe("alchemical slot field pricing", () => {
  it("dedicated and general slots multiply the per-slot cost by the delta", () => {
    const a = actor({ exaltType: "alchemical" });
    expect(price(a, field("system.splat.alchemical.dedicatedSlots", 1, 3))).toMatchObject({ xp: 8, confident: true });
    expect(price(a, field("system.splat.alchemical.generalSlots", 0, 2))).toMatchObject({ xp: 12, confident: true });
  });
  it("is free when the slot count does not grow", () => {
    expect(price(actor(), field("system.splat.alchemical.generalSlots", 3, 3)).xp).toBe(0);
  });
  it("priceAlchemicalCharmSlot handles each grade and unknowns", () => {
    expect(priceAlchemicalCharmSlot("general").xp).toBe(6);
    expect(priceAlchemicalCharmSlot("Dedicated").xp).toBe(4);
    expect(priceAlchemicalCharmSlot("upgrade").xp).toBe(2);
    expect(priceAlchemicalCharmSlot("zzz")).toEqual({ xp: 0, confident: false });
    expect(priceAlchemicalCharmSlot()).toEqual({ xp: 0, confident: false });
  });
});

describe("field pricing misc", () => {
  it("craft variants, specialties, essence, willpower, virtues", () => {
    expect(price(actor(), field("system.abilities.melee.specialties", 0, 2)).xp).toBe(6);
    expect(price(actor(), field("system.abilities.melee.specialties", 2, 2)).xp).toBe(0);
    expect(price(actor(), field("system.essence.value", 1, 2)).xp).toBe(8);
    expect(price(actor(), field("system.essence.value", 2, 1)).xp).toBe(0);
    expect(price(actor(), field("system.willpower.max", 5, 6)).xp).toBe(10);
    expect(price(actor(), field("system.willpower.max", 6, 5)).xp).toBe(0);
    expect(price(actor(), field("system.virtues.valor.value", 2, 3)).xp).toBe(6);
    expect(price(actor(), field("system.virtues.valor.value", 3, 2)).xp).toBe(0);
  });
  it("craft variants not growing are free", () => {
    expect(price(actor(), field("system.abilities.craft.variants.0.value", 2, 2)).xp).toBe(0);
  });
});

describe("charm pricing by exalt type", () => {
  const char = (exaltType, system, a = {}) => price(actor({ exaltType, ...a }), charm(system));

  it("solar sidereal-martial-arts charms cost the sidereal MA rates, unconfident", () => {
    const r = char("solar", { ability: "martialarts", martialArtsTier: "sidereal" });
    expect(r).toMatchObject({ xp: 15, confident: false });
    const fav = char("solar", { ability: "martialarts", keywords: ["Sidereal"] },
      { abilities: { martialarts: { caste: true }, martialArts: { caste: true } } });
    expect(fav).toMatchObject({ xp: 12, confident: false });
  });
  it("heretical keyword is a flat 9", () => {
    expect(char("solar", { keywords: ["Heretical"] })).toMatchObject({ xp: 9, confident: true });
  });
  it("submodules use purchaseXp or the submodule default", () => {
    expect(char("solar", { isSubmodule: true, purchaseXp: 4 }).xp).toBe(4);
    expect(char("solar", { isSubmodule: true }).xp).toBe(6);
  });
  it("eclipse pays a flat foreign-charm cost for non-native charms", () => {
    expect(char("solar", { exaltType: "lunar" }, { caste: "eclipse" })).toMatchObject({ xp: 16, confident: true });
    expect(char("solar", { exaltType: "lunar" }, { caste: "" })).toMatchObject({ xp: 16, confident: false });
  });
  it("lunar and sidereal pay 10 favored / 12 other", () => {
    const fav = { abilities: { melee: { caste: true } } };
    expect(char("lunar", { ability: "melee" }, fav).xp).toBe(10);
    expect(char("lunar", { ability: "melee" }).xp).toBe(12);
    expect(char("sidereal", { ability: "melee" }, fav).xp).toBe(10);
    expect(char("sidereal", { ability: "melee" }).xp).toBe(12);
  });
  it("terrestrial regular, unfavored MA, favored MA and celestial MA", () => {
    expect(char("terrestrial", { ability: "melee" }).xp).toBe(12);
    expect(char("terrestrial", { ability: "martialarts" }).xp).toBe(15);
    const fav = { abilities: { martialarts: { favored: true }, martialArts: { favored: true } } };
    expect(char("terrestrial", { ability: "martialarts" }, fav).xp).toBe(10);
    expect(char("terrestrial", { ability: "martialarts" }, { abilities: { martialarts: { caste: true }, martialArts: { caste: true } } }).xp).toBe(10);
    expect(char("terrestrial", { ability: "martialarts", martialArtsTier: "celestial" }))
      .toMatchObject({ xp: 18, confident: false });
    expect(char("terrestrial", { ability: "martialarts", keywords: ["celestial"] }, { abilities: { martialarts: { caste: true }, martialArts: { caste: true } } }))
      .toMatchObject({ xp: 15, confident: false });
  });
  it("alchemical charms are flat; MA is dearer", () => {
    expect(char("alchemical", { ability: "strength" }).xp).toBe(6);
    expect(char("alchemical", { ability: "martialarts" }).xp).toBe(11);
  });
  it("infernal MA, patron-discounted, and plain charms", () => {
    expect(char("infernal", { ability: "martialarts" }).xp).toBe(10);
    expect(char("infernal", { ability: "martialarts" }, { abilities: { martialarts: { caste: true }, martialArts: { caste: true } } }).xp).toBe(8);
    const inf = { splat: { infernal: { patron: "malfeas", favoredYozi: "ebon" } } };
    expect(char("infernal", { yoziPatron: "malfeas" }, inf).xp).toBe(8);
    expect(char("infernal", { yoziPatron: "ebon" }, inf).xp).toBe(8);
    expect(char("infernal", { yoziPatron: "other" }, inf).xp).toBe(10);
    expect(char("infernal", {}, inf).xp).toBe(10);
  });
  it("mortals pay nothing, unconfident", () => {
    expect(char("mortal", {})).toMatchObject({ xp: 0, confident: false });
  });
  it("the infernal fiend caste pays the foreign-charm rate", () => {
    expect(char("infernal", { exaltType: "solar" }, { caste: "fiend" }).xp).toBe(16);
  });
});

describe("spell, knack, background pricing", () => {
  const sp = { kind: "item", item: { type: "spell", name: "S", system: {} } };
  const spell = type => price(actor({ exaltType: type, abilities: { occult: { favored: true } } }), sp);
  const spellOther = type => price(actor({ exaltType: type }), sp);
  it("spells by exalt type", () => {
    expect(spell("solar").xp).toBe(8);
    expect(spellOther("abyssal").xp).toBe(10);
    expect(spell("lunar").xp).toBe(10);
    expect(spellOther("sidereal").xp).toBe(12);
    expect(spell("terrestrial")).toMatchObject({ xp: 10, confident: false });
    expect(spellOther("terrestrial").xp).toBe(12);
    expect(spellOther("alchemical")).toMatchObject({ xp: 6, confident: false });
    expect(spellOther("infernal")).toMatchObject({ xp: 9, confident: true });
    expect(spellOther("mortal")).toMatchObject({ xp: 0, confident: false });
  });
  it("knacks cost 11 only for lunars", () => {
    const k = t => price(actor({ exaltType: t }), { kind: "item", item: { type: "knack", name: "K", system: {} } });
    expect(k("lunar")).toMatchObject({ xp: 11, confident: true });
    expect(k("solar")).toMatchObject({ xp: 0, confident: false });
  });
  it("unknown item types are free and unconfident", () => {
    expect(price(actor(), { kind: "item", item: { type: "weapon", name: "W" } })).toMatchObject({ xp: 0, confident: false });
  });
  it("a missing item yields nothing", () => {
    expect(price(actor(), { kind: "item", item: null })).toMatchObject({ xp: 0, confident: false });
  });
  it("backgrounds respect the backgroundMethod setting", () => {
    const bg = { kind: "item", item: { type: "background", name: "B", system: { value: 3 } } };
    const get = vi.spyOn(game.settings, "get");
    get.mockImplementation((_, key) => key === "backgroundMethod" ? "free" : null);
    expect(price(actor(), bg).xp).toBe(0);
    get.mockImplementation((_, key) => key === "backgroundMethod" ? "xp" : null);
    expect(price(actor(), bg).xp).toBe(9);
  });
});
