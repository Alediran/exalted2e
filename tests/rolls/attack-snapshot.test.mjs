// tests/rolls/attack-snapshot.test.mjs
import { describe, it, expect } from "vitest";
import { buildAttackSnapshot } from "../../module/rolls/attack-snapshot.mjs";

// A full context. Every name the snapshot reads must be here, so a name that the
// move forgot throws a ReferenceError in this test.
function makeCtx(over = {}) {
  const actor = { id: "a1", name: "Ana", items: [], effects: [], system: {}, flags: {} };
  return {
    actor,
    sys: { bonuses: { damageBonus: 2 } },
    rollData: {},
    evalInt: (f) => Number(f) || 0,
    options: {},
    weaponId: "w1",
    modeIndex: 0,
    mode: { tags: ["Overwhelming"], overwhelming: 2, damageType: "lethal", effectiveDamage: 5 },
    displayName: "Sword",
    result: { diceDetails: [{ face: 9 }], pool: 7, botch: false },
    displaySuccesses: 4,
    externalPenalty: 1,
    dialogResult: { stunt: 2, moteType: "peripheral" },
    totalMoteCost: 3,
    firstExcDice: 1,
    secondExcSuccesses: 0,
    attackerHasThirdExc: false,
    excKey: "melee",
    resolvedAmmoItem: null,
    charmAttackBonus: { extraDamageDice: 1, extraPostSoakDamageDice: 0, soakPiercing: 0, ignoresArmor: false, ignoreRangeBand: false },
    activatedCharmItems: [],
    activatedCharms: [{ name: "Fury" }],
    isUnexpected: false,
    finalDamageType: "lethal",
    holyUpgraded: false,
    axiomaticUpgraded: false,
    isMelee: true,
    isInstantCharmAttack: false,
    strVal: 3,
    targetId: "t1", targetKeyId: "k1", targetName: "Bob",
    targetDodgeDV: 3, targetParryDV: 4, targetBaseDodgeDV: 3, targetBaseParryDV: 4,
    unblockable: false, undodgeable: false,
    targetSoak: 2, targetArmorSoak: 1, targetHardness: 0,
    attackTargetNumber: 7,
    charmExtraMax: 0, extraActionMoteCost: 0, charmSpeed: 5, baseSpeed: 5,
    aimBonus: 0, rangeBand: null, rangePenalty: 0, rangeBandLabel: null,
    terrainBonus: { attackerDiceBonus: 0, defenderDVBonus: 0, defenderSoakBonus: 0 },
    ...over,
  };
}

describe("buildAttackSnapshot", () => {
  it("copies the roll and target facts", () => {
    const a = buildAttackSnapshot(makeCtx());
    expect(a).toMatchObject({
      actorId: "a1", actorName: "Ana", weaponName: "Sword", pool: 7, successes: 4,
      stunt: 2, moteCost: 3, targetId: "t1", targetName: "Bob",
      targetDodgeDV: 3, targetParryDV: 4, targetSoak: 2, targetArmorSoak: 1,
      weaponId: "w1", modeIndex: 0, defense: null, attackCharms: ["Fury"],
    });
  });
  it("carries the picked specialty, null when none or when the dialog did not report it", () => {
    const spec = { name: "Swords", value: 1 };
    expect(buildAttackSnapshot(makeCtx({ dialogResult: { stunt: 0, specialty: spec } })).specialty).toEqual(spec);
    expect(buildAttackSnapshot(makeCtx({ dialogResult: { stunt: 0, specialty: null } })).specialty).toBeNull();
    expect(buildAttackSnapshot(makeCtx()).specialty).toBeNull();
  });

  it("builds the damage label from type and Overwhelming", () => {
    expect(buildAttackSnapshot(makeCtx()).damageTypeLabel).toBe("L/2");
    expect(buildAttackSnapshot(makeCtx({ finalDamageType: "bashing", mode: { tags: [], damageType: "bashing", effectiveDamage: 3 } })).damageTypeLabel).toBe("B");
    expect(buildAttackSnapshot(makeCtx({ finalDamageType: "aggravated" })).damageTypeLabel.startsWith("A")).toBe(true);
  });
  it("adds charm and bonus damage to the weapon damage", () => {
    // effectiveDamage 5 + extraDamageDice 1 + sys.bonuses.damageBonus 2
    expect(buildAttackSnapshot(makeCtx()).weaponDamage).toBe(8);
  });
  it("uses the ammo damage bonus when ammo is resolved", () => {
    const a = buildAttackSnapshot(makeCtx({ resolvedAmmoItem: { system: { damageBonus: 9, soakMod: "halved" } } }));
    expect(a.weaponDamage).toBe(9 + 1 + 2);
    expect(a.ammoSoakMod).toBe("halved");
  });
  it("adds Strength only for melee non-instant charm attacks", () => {
    expect(buildAttackSnapshot(makeCtx()).addStrength).toBe(true);
    expect(buildAttackSnapshot(makeCtx({ isInstantCharmAttack: true })).addStrength).toBe(false);
    expect(buildAttackSnapshot(makeCtx({ isMelee: false })).addStrength).toBe(false);
  });
  it("records the original damage type only when an upgrade happened", () => {
    expect(buildAttackSnapshot(makeCtx()).originalDamageType).toBeNull();
    expect(buildAttackSnapshot(makeCtx({ holyUpgraded: true })).originalDamageType).toBe("lethal");
  });
  it("turns zero or missing optional numbers into null", () => {
    const a = buildAttackSnapshot(makeCtx());
    expect(a.aimBonus).toBeNull();
    expect(a.rangeBand).toBeNull();
    expect(a.rangePenalty).toBeNull();
    expect(a.extraActionsAvailable).toBeNull();
    expect(a.effectiveSpeed).toBeNull();
    expect(a.terrainAttackerDice).toBeNull();
  });
  it("reports a changed speed and a range penalty", () => {
    const a = buildAttackSnapshot(makeCtx({ charmSpeed: 4, rangeBand: "short", rangePenalty: -1, rangeBandLabel: "Short" }));
    expect(a.effectiveSpeed).toBe(4);
    expect(a.rangeBand).toBe("short");
    expect(a.rangePenalty).toBe(-1);
    expect(a.rangeBandLabel).toBe("Short");
  });
  it("drops the range penalty when a charm ignores range bands", () => {
    const a = buildAttackSnapshot(makeCtx({ rangeBand: "short", rangePenalty: -1, charmAttackBonus: { ignoreRangeBand: true } }));
    expect(a.rangePenalty).toBeNull();
  });
  it("sums soak reduction and picks the damage-driven penalty from activated charms", () => {
    const charms = [
      { system: { soakReductionOnHit: { enabled: true, bashingReduction: 1, lethalReduction: 2, duration: "scene" } } },
      { system: { soakReductionOnHit: { enabled: true, bashingReduction: 1 } } },
      { system: { damageDrivenPenalty: { enabled: true, perHL: 2, scope: "physical" } } },
    ];
    const a = buildAttackSnapshot(makeCtx({ activatedCharmItems: charms }));
    expect(a.soakReductionOnHit).toEqual({ bashing: 2, lethal: 2, duration: "scene" });
    expect(a.damageDrivenPenalty).toEqual({ perHL: 2, scope: "physical" });
  });
  it("flags homing only on a first attack with a homing charm", () => {
    const charm = [{ system: { homingAttack: true } }];
    expect(buildAttackSnapshot(makeCtx({ activatedCharmItems: charm })).homingAttack).toBe(true);
    expect(buildAttackSnapshot(makeCtx({ activatedCharmItems: charm, options: { isHomingReattack: true } })).homingAttack).toBe(false);
  });
  it("carries counterattack links from options", () => {
    const a = buildAttackSnapshot(makeCtx({ options: { isCounterattack: true, originalAttackMessageId: "m9" } }));
    expect(a.isCounterattack).toBe(true);
    expect(a.originalAttackMessageId).toBe("m9");
  });
});
