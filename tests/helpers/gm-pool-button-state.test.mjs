import { describe, it, expect } from "vitest";
import { gmPoolButtonState } from "../../module/helpers/gm-roll-pool.mjs";

const A = "aaaaaaaaaaaaaaaa";
const B = "bbbbbbbbbbbbbbbb";
const rec = (rolls = []) => ({ difficulty: 2, rolls });

describe("gmPoolButtonState", () => {
  it("is open for a viewer with no actor", () => {
    expect(gmPoolButtonState({ record: rec(), actorId: null })).toBe("open");
    expect(gmPoolButtonState({ record: rec(), actorId: "" })).toBe("open");
  });
  it("is open when there is no record", () => {
    expect(gmPoolButtonState({ record: null, actorId: A })).toBe("open");
  });
  it("is rolled when the viewer's actor already has a row", () => {
    expect(gmPoolButtonState({ record: rec([{ actorId: A }]), actorId: A })).toBe("rolled");
  });
  it("is open for another actor on the same card", () => {
    expect(gmPoolButtonState({ record: rec([{ actorId: A }]), actorId: B })).toBe("open");
  });
  it("is rolled while a roll is in flight", () => {
    expect(gmPoolButtonState({ record: rec(), actorId: A, pending: true })).toBe("rolled");
  });
  it("defaults pending to false", () => {
    expect(gmPoolButtonState({ record: rec(), actorId: A })).toBe("open");
  });
  it("is open for no arguments", () => {
    expect(gmPoolButtonState()).toBe("open");
  });
});
