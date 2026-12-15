import { describe, it, expect, vi } from "vitest";

describe("unarmedWeaponData", () => {
  it("uses the leather glove icon", async () => {
    vi.stubGlobal("game", { i18n: { localize: k => k } });
    const { unarmedWeaponData, UNARMED_ICON } = await import("../../module/migration/unarmed-weapon.mjs");
    expect(UNARMED_ICON).toBe("icons/equipment/hand/glove-simple-leather-orange.webp");
    expect(unarmedWeaponData().img).toBe(UNARMED_ICON);
    vi.unstubAllGlobals();
  });
});
