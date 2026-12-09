import { describe, it, expect, vi } from "vitest";
import { ExaltedActor } from "../../module/documents/actor.mjs";

function derive(items, committed = { personal: 0, peripheral: 0 }) {
  const sys = { motes: {
    personal:   { max: 10, committed: committed.personal },
    peripheral: { max: 20, committed: committed.peripheral }
  } };
  ExaltedActor.prototype._applyArtifactCommitment.call({ items }, sys);
  return sys.motes;
}
const charm = (active, c) => ({ type: "charm", system: { active }, flags: { exalted2e: { committedMotes: c } } });

describe("_applyArtifactCommitment with charm commitments", () => {
  it("lowers effectiveMax by the active charm commitment", () => {
    const m = derive([charm(true, { personal: 1, peripheral: 4 })]);
    expect(m.peripheral.charmCommitted).toBe(4);
    expect(m.personal.charmCommitted).toBe(1);
    expect(m.peripheral.totalCommitted).toBe(4);
    expect(m.peripheral.effectiveMax).toBe(16);
    expect(m.personal.effectiveMax).toBe(9);
  });
  it("adds on top of the manual committed field", () => {
    const m = derive([charm(true, { personal: 0, peripheral: 4 })], { personal: 0, peripheral: 3 });
    expect(m.peripheral.totalCommitted).toBe(7);
    expect(m.peripheral.effectiveMax).toBe(13);
  });
  it("releases when the charm is inactive", () => {
    const m = derive([charm(false, { personal: 0, peripheral: 4 })]);
    expect(m.peripheral.charmCommitted).toBe(0);
    expect(m.peripheral.effectiveMax).toBe(20);
  });
});

describe("recoverMotes caps at effectiveMax", () => {
  it("cannot recover past the committed ceiling", async () => {
    const actor = {
      type: "character",
      system: { motes: { peripheral: { value: 14, max: 20, effectiveMax: 16 } } },
      update: vi.fn().mockResolvedValue(true)
    };
    await ExaltedActor.prototype.recoverMotes.call(actor, 10, "peripheral");
    expect(actor.update).toHaveBeenCalledWith({ "system.motes.peripheral.value": 16 });
  });
  it("falls back to max when effectiveMax is missing", async () => {
    const actor = {
      type: "character",
      system: { motes: { peripheral: { value: 14, max: 20 } } },
      update: vi.fn().mockResolvedValue(true)
    };
    await ExaltedActor.prototype.recoverMotes.call(actor, 10, "peripheral");
    expect(actor.update).toHaveBeenCalledWith({ "system.motes.peripheral.value": 20 });
  });
});
