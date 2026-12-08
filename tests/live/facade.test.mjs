import { describe, it, expect, vi, beforeEach } from "vitest";
import { emit, isEnabled, audienceForActors, flows, registerStep, runStepLocal } from "../../module/live/live.mjs";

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

  it("runs a registered step locally and rejects an unknown one", async () => {
    registerStep("test.step", async ({ event, choice }) => ({ got: event.payload.stepInput, choice, step: event.prompt.step }));
    expect(await runStepLocal("test.step", { a: 1 })).toEqual({ got: { a: 1 }, choice: "local", step: "test.step" });
    await expect(runStepLocal("nope", {})).rejects.toThrow(/unknown live step/);
  });

  it("exposes a flow store", () => {
    expect(flows.size).toBe(0);
  });
});
