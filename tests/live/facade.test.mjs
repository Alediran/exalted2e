import { describe, it, expect, vi, beforeEach } from "vitest";
import { emit, isEnabled, audienceForActors, flows } from "../../module/live/live.mjs";

describe("live facade (setting off)", () => {
  beforeEach(() => { game.settings.get = () => false; });

  it("isEnabled reads the world setting", () => {
    expect(isEnabled()).toBe(false);
    game.settings.get = (ns, key) => key === "ephemeralUi";
    expect(isEnabled()).toBe(true);
  });

  it("emit runs the legacy callback and returns null when off", async () => {
    const legacy = vi.fn();
    await expect(emit({ type: "t", audience: ["u"] }, { legacy })).resolves.toBeNull();
    expect(legacy).toHaveBeenCalledTimes(1);
  });

  it("audienceForActors uses owner permission plus GMs", () => {
    game.users = { contents: [
      { id: "gm", isGM: true, active: true },
      { id: "p1", isGM: false, active: true },
      { id: "p2", isGM: false, active: true },
    ] };
    const actor = { testUserPermission: (u) => u.id === "p1" };
    expect(audienceForActors([actor]).sort()).toEqual(["gm", "p1"]);
  });

  it("exposes a flow store", () => {
    expect(flows.size).toBe(0);
  });
});
