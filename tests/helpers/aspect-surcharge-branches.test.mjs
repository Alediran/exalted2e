import { describe, it, expect } from "vitest";
import { getOutOfAspectSurcharge, getForeignCharmSurcharge, getCelestialMASurcharge } from "../../module/helpers/aspect-surcharge.mjs";

const actor = (over = {}, items) => ({
  system: { exaltType: "terrestrial", caste: "fire", abilities: { martialArts: { caste: false }, melee: { caste: false } }, ...over },
  ...(items ? { items } : {})
});
const charm = (system) => ({ system });

describe("getCelestialMASurcharge branches", () => {
  const celestial = { ability: "martialarts", martialArtsTier: "celestial", martialArtsElement: "fire" };

  it("is 0 for non-terrestrial, non-MA and terrestrial-tier charms", () => {
    expect(getCelestialMASurcharge(actor({ exaltType: "solar" }), charm(celestial))).toBe(0);
    expect(getCelestialMASurcharge(actor(), charm({ ...celestial, ability: "melee" }))).toBe(0);
    expect(getCelestialMASurcharge(actor(), charm({ ability: "martialarts", exaltType: "terrestrial" }))).toBe(0);
    expect(getCelestialMASurcharge(null, null)).toBe(0);
  });

  it("works with an actor that has no items collection (in-aspect = free, out-of-aspect = +1)", () => {
    expect(getCelestialMASurcharge(actor({ caste: "fire" }), charm(celestial))).toBe(0);
    expect(getCelestialMASurcharge(actor({ caste: "water" }), charm(celestial))).toBe(1);
  });

  it("derives sidereal tier from exaltType and non-elemental style always costs 1", () => {
    expect(getCelestialMASurcharge(actor(), charm({ ability: "martialarts", exaltType: "solar" }))).toBe(1);
  });

  it("ignores non-charm and element-less items when checking initiation", () => {
    const items = [{ type: "weapon", system: { martialArtsElement: "water" } }, { type: "charm", system: {} }];
    expect(getCelestialMASurcharge(actor({ caste: "fire" }, items), charm(celestial))).toBe(0);
  });

  it("mastery of the element exempts out-of-aspect charm; mastery of another does not", () => {
    const own = [{ type: "charm", system: { martialArtsElement: "fire", grantsMastery: true } }];
    expect(getCelestialMASurcharge(actor({ caste: "water" }, own), charm(celestial))).toBe(0);
    const mixed = [
      { type: "charm", system: { martialArtsElement: "fire", grantsMastery: true } },
      { type: "charm", system: { martialArtsElement: "air" } }
    ];
    expect(getCelestialMASurcharge(actor({ caste: "water" }, mixed), charm(celestial))).toBe(1);
  });
});

describe("getOutOfAspectSurcharge branches", () => {
  it("returns 0 for missing ability, missing ability data, caste ability", () => {
    expect(getOutOfAspectSurcharge(actor(), charm({}))).toBe(0);
    expect(getOutOfAspectSurcharge(actor(), charm({ ability: "war" }))).toBe(0);
    expect(getOutOfAspectSurcharge(actor({ abilities: { melee: { caste: true } } }), charm({ ability: "melee" }))).toBe(0);
    expect(getOutOfAspectSurcharge(actor({ abilities: { melee: { caste: false } } }), charm({ ability: "melee" }))).toBe(1);
  });

  it("MA charms: missing martialArts data is free, caste MA is free, else 1", () => {
    const ma = charm({ ability: "martialarts" });
    expect(getOutOfAspectSurcharge(actor({ abilities: {} }), ma)).toBe(0);
    expect(getOutOfAspectSurcharge(actor({ abilities: { martialArts: { caste: true } } }), ma)).toBe(0);
    expect(getOutOfAspectSurcharge(actor(), ma)).toBe(1);
    expect(getOutOfAspectSurcharge(actor(), charm({ ability: "martialarts", martialArtsTier: "sidereal" }))).toBe(0);
  });

  it("mastery of fire exempts fire-element abilities only", () => {
    const items = [{ type: "charm", system: { martialArtsElement: "fire", grantsMastery: true } }];
    expect(getOutOfAspectSurcharge(actor({}, items), charm({ ability: "melee" }))).toBe(0);
    expect(getOutOfAspectSurcharge(actor({ abilities: { archery: { caste: false } } }, items), charm({ ability: "archery" }))).toBe(1);
  });
});

describe("getForeignCharmSurcharge branches", () => {
  const eclipse = (extra = {}) => ({ system: { exaltType: "solar", caste: "eclipse", ...extra } });
  it("0 for non-eclipse-like casters", () => {
    expect(getForeignCharmSurcharge({ system: { exaltType: "solar", caste: "dawn" } }, charm({ exaltType: "lunar" }))).toBe(0);
    expect(getForeignCharmSurcharge(null, null)).toBe(0);
  });
  it("0 for permanent, blank, same-type, MA and mirror charms", () => {
    expect(getForeignCharmSurcharge(eclipse(), charm({ exaltType: "lunar", duration: "permanent" }))).toBe(0);
    expect(getForeignCharmSurcharge(eclipse(), charm({}))).toBe(0);
    expect(getForeignCharmSurcharge(eclipse(), charm({ exaltType: "solar" }))).toBe(0);
    expect(getForeignCharmSurcharge(eclipse(), charm({ exaltType: "martialarts" }))).toBe(0);
    expect(getForeignCharmSurcharge(eclipse(), charm({ exaltType: "abyssal" }))).toBe(0);
    expect(getForeignCharmSurcharge({ system: { exaltType: "abyssal", caste: "eclipse" } }, charm({ exaltType: "solar" }))).toBe(0);
  });
  it("2 for genuinely foreign charms, including Infernal Fiend", () => {
    expect(getForeignCharmSurcharge(eclipse(), charm({ exaltType: "lunar" }))).toBe(2);
    expect(getForeignCharmSurcharge({ system: { exaltType: "infernal", caste: "fiend" } }, charm({ exaltType: "solar" }))).toBe(2);
    expect(getForeignCharmSurcharge({ system: { exaltType: "infernal", caste: "fiend" } }, charm({ exaltType: "infernal" }))).toBe(0);
  });
});
