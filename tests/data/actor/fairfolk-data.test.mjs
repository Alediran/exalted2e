import { describe, it, expect } from "vitest";
import { FairFolkData, GRACE_VIRTUE_MAP, GRACE_CASTE_ABILITIES } from "../../../module/data/actor/fairfolk-data.mjs";
import { makeCharacterSystem } from "../../_helpers/make-actor.mjs";

const HEALTH = { aggravated: 0, lethal: 0, bashing: 0, totalBoxes: 7 };

function prep(overrides, items = []) {
  const d = Object.create(FairFolkData.prototype);
  Object.assign(d, makeCharacterSystem(), { health: { ...HEALTH }, motes: { personal: {} }, willpower: { value: 5, max: 5 } }, overrides);
  d.parent = { items };
  d.prepareDerivedData();
  return d;
}
const attrs = (dex) => ({ ...makeCharacterSystem().attributes, dexterity: { value: dex } });
const abil = (o) => {
  const b = makeCharacterSystem().abilities;
  for (const [k, v] of Object.entries(o)) b[k] = { ...b[k], value: v };
  return b;
};
const weapon = (modes, equipped = true) => ({ type: "weapon", system: { equipped, modes } });

describe("FairFolkData constants", () => {
  it("grace maps", () => {
    expect(GRACE_VIRTUE_MAP.cup).toBe("compassion");
    expect(GRACE_CASTE_ABILITIES.heart).toContain("dodge");
  });
});

describe("FairFolkData parry DV from weapons", () => {
  it("uses Melee for an equipped melee weapon mode", () => {
    const d = prep({ attributes: attrs(4), abilities: abil({ melee: 3, martialArts: 0 }), essence: { value: 1 } },
      [weapon([{ range: 0, effectiveDefense: 1 }])]);
    expect(d.parryDVBase).toBe(2);
    expect(d.parryDV).toBe(Math.floor((4 + 3 + 1) / 2));
  });
  it("Natural tag uses Martial Arts; MA tag uses MA only when higher than Melee", () => {
    const natural = prep({ attributes: attrs(3), abilities: abil({ melee: 1, martialArts: 5 }), essence: { value: 1 } },
      [weapon([{ range: 0, tags: ["Natural"] }])]);
    expect(natural.parryDV).toBe(4);
    const maLow = prep({ attributes: attrs(3), abilities: abil({ melee: 5, martialArts: 2 }), essence: { value: 1 } },
      [weapon([{ range: 0, tags: ["Martial Arts"] }])]);
    expect(maLow.parryDV).toBe(4);
    const maHigh = prep({ attributes: attrs(3), abilities: abil({ melee: 1, martialArts: 5 }), essence: { value: 1 } },
      [weapon([{ range: 0, tags: ["Martial Arts"] }])]);
    expect(maHigh.parryDV).toBe(4);
  });
  it("skips unequipped, non-weapon and ranged modes; keeps best", () => {
    const d = prep({ attributes: attrs(2), abilities: abil({ melee: 5 }), essence: { value: 1 } }, [
      weapon([{ range: 0 }], false),
      { type: "armor", system: { equipped: true } },
      weapon([{ range: 30 }]),
      weapon([{ effectiveRange: 0 }, { range: 0, effectiveDefense: 2 }])
    ]);
    expect(d.parryDV).toBe(Math.floor((2 + 5 + 2) / 2));
  });
  it("handles missing modes and missing parent items", () => {
    const d = prep({ attributes: attrs(2), abilities: abil({}), essence: { value: 1 } }, [{ type: "weapon", system: { equipped: true } }]);
    expect(d.parryDV).toBe(d.parryDVBase);
    const e = Object.create(FairFolkData.prototype);
    Object.assign(e, makeCharacterSystem(), { health: { ...HEALTH }, motes: { personal: {} }, willpower: { max: 5 } });
    e.prepareDerivedData();
    expect(e.parryDV).toBe(e.parryDVBase);
  });
});

describe("FairFolkData derived stats", () => {
  it("motes, wound penalty, joinBattle, dash, soak, MDV", () => {
    const d = prep({ essence: { value: 3 }, health: { aggravated: 0, lethal: 5, bashing: 0, totalBoxes: 7 } });
    expect(d.motes.personal.max).toBe(30);
    expect(d.health.woundPenalty).toBe(-1);
    expect(d.joinBattle).toBe(d.attributes.wits.value + d.abilities.awareness.value);
    expect(d.dash).toBe(d.attributes.dexterity.value + 3);
    expect(d.naturalSoak.lethal).toBe(0);
    expect(d.parryMDV.best).toBe(Math.max(d.parryMDV.byPresence, d.parryMDV.byBureaucracy));
  });
  it("incapacitated at full damage", () => {
    const d = prep({ health: { aggravated: 4, lethal: 2, bashing: 5, totalBoxes: 7 } });
    expect(d.health.incapacitated).toBe(true);
    expect(d.health.totalDamage).toBe(7);
    expect(d.health.woundPenalty).toBe(-4);
  });
});
