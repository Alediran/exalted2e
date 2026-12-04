import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { CHARM_EFFECT_CATEGORIES } from "../../module/helpers/effects-categories.mjs";
import { EFFECT_CATEGORY_IDS } from "../../module/helpers/effects-filter.mjs";

const template = fs.readFileSync("templates/item/charm/tab-effects.hbs", "utf8");
const ids = [...template.matchAll(/data-effect="([A-Za-z]+)"/g)].map(m => m[1]);

describe("CHARM_EFFECT_CATEGORIES", () => {
  it("only uses known categories", () => {
    for (const [id, cat] of Object.entries(CHARM_EFFECT_CATEGORIES)) {
      expect(EFFECT_CATEGORY_IDS, `${id} -> ${cat}`).toContain(cat);
    }
  });
  it("has an entry for every effect id used in the template", () => {
    const missing = [...new Set(ids)].filter(id => !(id in CHARM_EFFECT_CATEGORIES));
    expect(missing).toEqual([]);
  });
  it("has no entry that the template never uses", () => {
    const unused = Object.keys(CHARM_EFFECT_CATEGORIES).filter(id => !ids.includes(id));
    expect(unused).toEqual([]);
  });
  it("the template tags 113 sections (104 base, 9 tier)", () => {
    expect(ids).toHaveLength(113);
  });
});
