import { describe, it, expect } from "vitest";
import { hazardAction, hazardPoolSize, hazardTraumaLabelKey, hazardTraumaLabel, hazardDamageMessage, hazardTraumaInline, hazardTraumaLine, resolveHazardName } from "../../../module/data/region-behaviors/hazard-math.mjs";

describe("hazardAction", () => {
  it("immune wins even for a player-owned actor with difficulty", () => {
    expect(hazardAction({ immune: true, hasPlayerOwner: true, resistDifficulty: 3 })).toBe("immune");
  });
  it("player-owned + difficulty>0 → resist", () => {
    expect(hazardAction({ immune: false, hasPlayerOwner: true, resistDifficulty: 3 })).toBe("resist");
  });
  it("player-owned but difficulty 0 → apply", () => {
    expect(hazardAction({ immune: false, hasPlayerOwner: true, resistDifficulty: 0 })).toBe("apply");
  });
  it("non-player-owned (NPC) → apply regardless of difficulty", () => {
    expect(hazardAction({ immune: false, hasPlayerOwner: false, resistDifficulty: 5 })).toBe("apply");
  });
});

describe("hazardPoolSize", () => {
  it("returns the evaluated pool when positive", () => {
    expect(hazardPoolSize("7", {}, () => 7)).toBe(7);
  });
  it("floors at 1 when the formula evaluates to 0 or negative", () => {
    expect(hazardPoolSize("0", {}, () => 0)).toBe(1);
    expect(hazardPoolSize("x", {}, () => -3)).toBe(1);
  });
  it("passes damagePool, rollData, and fallback 5 to the evaluator", () => {
    const seen = [];
    hazardPoolSize("@str", { str: 4 }, (f, rd, fb) => { seen.push([f, rd, fb]); return 4; });
    expect(seen[0]).toEqual(["@str", { str: 4 }, 5]);
  });
});

/** Minimal i18n stand-in: localize returns "L(key)", format fills {x} like Foundry. */
const i18n = {
  localize: k => `L(${k})`,
  format:   (k, data) => `F(${k}):` + Object.entries(data).map(([a, b]) => `${a}=${b}`).join(","),
};

describe("hazardTraumaLabelKey", () => {
  it("maps each trauma type to its damage label key", () => {
    expect(hazardTraumaLabelKey("bashing")).toBe("EX2E.DamageBashing");
    expect(hazardTraumaLabelKey("lethal")).toBe("EX2E.DamageLethal");
    expect(hazardTraumaLabelKey("aggravated")).toBe("EX2E.DamageAggravated");
  });
  it("returns null for an unknown type", () => {
    expect(hazardTraumaLabelKey("fire")).toBeNull();
    expect(hazardTraumaLabelKey(undefined)).toBeNull();
  });
});

describe("hazardDamageMessage", () => {
  const base = { actorName: "Sole", traumaType: "lethal", hazardName: "Lava Field" };

  it("formats actor, hits, localized type and hazard", () => {
    expect(hazardDamageMessage({ ...base, hits: 3 }, i18n))
      .toBe("F(EX2E.HazardDamageMsg):actor=Sole,hits=3,type=l(ex2e.damagelethal),hazard=Lava Field");
  });

  it("returns null when there are no hits (no damage message on 0 successes)", () => {
    expect(hazardDamageMessage({ ...base, hits: 0 }, i18n)).toBeNull();
    expect(hazardDamageMessage({ ...base, hits: undefined }, i18n)).toBeNull();
  });

  it("falls back to the raw type string for an unknown trauma type", () => {
    expect(hazardDamageMessage({ ...base, traumaType: "fire", hits: 1 }, i18n)).toContain("type=fire");
  });
});

describe("hazardTraumaLabel", () => {
  it("localizes a known type", () => {
    expect(hazardTraumaLabel("lethal", i18n)).toBe("L(EX2E.DamageLethal)");
  });
  it("returns the raw string for an unknown type", () => {
    expect(hazardTraumaLabel("fire", i18n)).toBe("fire");
  });
  it("returns an empty string for undefined", () => {
    expect(hazardTraumaLabel(undefined, i18n)).toBe("");
  });
  it("hazardDamageMessage with undefined type gives an empty type", () => {
    expect(hazardDamageMessage({ actorName: "Sole", hits: 2, traumaType: undefined, hazardName: "X" }, i18n))
      .toContain("type=,");
  });
});

describe("hazard sentence casing", () => {
  const es = {
    lang: "es",
    localize: k => ({ "EX2E.DamageLethal": "Letal" })[k] ?? k,
    format: (k, d) => k === "EX2E.HazardTraumaLine" ? `daño ${d.type}`.replace(/^d/, "D")
      : `${d.actor} recibe ${d.hits} de daño ${d.type} de ${d.hazard}.`,
  };
  it("lower-cases the type inside the damage sentence", () => {
    expect(hazardDamageMessage({ actorName: "Sole", hits: 2, traumaType: "lethal", hazardName: "Lava" }, es))
      .toBe("Sole recibe 2 de daño letal de Lava.");
  });
  it("hazardTraumaInline lower-cases; hazardTraumaLine keeps the line start capitalised", () => {
    expect(hazardTraumaInline("lethal", es)).toBe("letal");
    expect(hazardTraumaLine("lethal", es)).toBe("Daño letal");
    const en = { lang: "en", localize: () => "Lethal", format: (k, d) => `${d.type} damage` };
    expect(hazardTraumaLine("lethal", en)).toBe("Lethal damage");
  });
});

describe("resolveHazardName", () => {
  it("prefers the button's data-hazard-name", () => {
    expect(resolveHazardName("Lava", "Old Flavor")).toBe("Lava");
  });
  it("falls back to the .roll-flavor text of a card posted before Phase 2, trimmed", () => {
    expect(resolveHazardName(undefined, "  Acid Pit \n")).toBe("Acid Pit");
    expect(resolveHazardName("   ", "Acid Pit")).toBe("Acid Pit");
  });
  it("falls back to 'Hazard' when both are empty or missing", () => {
    expect(resolveHazardName("", "   ")).toBe("Hazard");
    expect(resolveHazardName(undefined, undefined)).toBe("Hazard");
    expect(resolveHazardName(null, null)).toBe("Hazard");
  });
});
