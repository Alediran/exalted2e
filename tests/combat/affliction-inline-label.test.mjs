import { describe, it, expect } from "vitest";
import { damageTypeInline } from "../../module/combat/affliction-math.mjs";

const make = (labels, lang) => ({ lang, localize: key => labels[key] ?? key });
const es = make({ "EX2E.DamageBashing": "Contundente", "EX2E.DamageLethal": "Letal", "EX2E.DamageAggravated": "Agravado" }, "es");
const en = make({ "EX2E.DamageBashing": "Bashing", "EX2E.DamageLethal": "Lethal", "EX2E.DamageAggravated": "Aggravated" }, "en");

describe("damageTypeInline", () => {
  it("lower-cases the Spanish labels for use inside a sentence", () => {
    expect(damageTypeInline("lethal", es)).toBe("letal");
    expect(damageTypeInline("bashing", es)).toBe("contundente");
    expect(damageTypeInline("aggravated", es)).toBe("agravado");
  });
  it("lower-cases the English labels for use inside a sentence", () => {
    expect(damageTypeInline("lethal", en)).toBe("lethal");
    expect(damageTypeInline("bashing", en)).toBe("bashing");
    expect(damageTypeInline("aggravated", en)).toBe("aggravated");
  });
  it("lower-cases an unknown raw type and gives '' for undefined", () => {
    expect(damageTypeInline("Fire", en)).toBe("fire");
    expect(damageTypeInline(undefined, en)).toBe("");
  });
  it("works when the i18n stub has no lang", () => {
    expect(damageTypeInline("lethal", { localize: () => "LETHAL" })).toBe("lethal");
  });
  it("builds the Spanish poison sentence without a capital letter", () => {
    const sentence = "3 daño {type} tras resistencia".replace("{type}", damageTypeInline("lethal", es));
    expect(sentence).toBe("3 daño letal tras resistencia");
  });
});
