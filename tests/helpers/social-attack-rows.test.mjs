import { describe, it, expect } from "vitest";
import { buildSocialAttackRows } from "../../module/helpers/social-attack-rows.mjs";

describe("buildSocialAttackRows", () => {
  const system = {
    attributes: { charisma: { value: 3 }, manipulation: { value: 4 } },
    abilities:  { investigation: { value: 1 }, performance: { value: 2 }, presence: { value: 5 } },
  };
  it("builds six rows: two attributes by three abilities", () => {
    const rows = buildSocialAttackRows(system);
    expect(rows).toHaveLength(6);
    expect(rows.map(r => `${r.attribute}/${r.ability}`)).toEqual([
      "charisma/investigation", "charisma/performance", "charisma/presence",
      "manipulation/investigation", "manipulation/performance", "manipulation/presence",
    ]);
  });
  it("adds attribute and ability for the pool", () => {
    const rows = buildSocialAttackRows(system);
    expect(rows[0].pool).toBe(4);
    expect(rows[5].pool).toBe(9);
  });
  it("Performance reaches everyone in range, the others one target", () => {
    const rows = buildSocialAttackRows(system);
    expect(rows.find(r => r.ability === "performance").targetKey).toBe("EX2E.SocialTargetAll");
    expect(rows.find(r => r.ability === "presence").targetKey).toBe("EX2E.SocialTargetOne");
  });
  it("treats missing data as zero", () => {
    expect(buildSocialAttackRows({})[0].pool).toBe(0);
  });
});
