// Undo releases a charm's mote commitment; activateCharm records it. Fakes for the first, source pins for the second.
import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { reverseCharmRecord } from "../../module/documents/charm-reversal.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = rel => fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");

function fakeActor(charm) {
  return { system: { motes: {} }, update: vi.fn(), items: { get: () => charm } };
}
function fakeCharm({ active = true, flag = null, keywords = [] } = {}) {
  return { system: { active, keywords, stackCount: 2 }, flags: { exalted2e: { committedMotes: flag } },
    update: vi.fn().mockResolvedValue(true), _removeCharmWeaponArtifacts: vi.fn() };
}

describe("Undo releases the commitment", () => {
  it("toggle-on undo clears the flag", async () => {
    const charm = fakeCharm({ flag: { personal: 0, peripheral: 4 } });
    await reverseCharmRecord({ charmId: "c", ledger: { toggledOn: true, committed: { personal: 0, peripheral: 4 } } }, fakeActor(charm));
    expect(charm.update).toHaveBeenCalledWith({ "system.active": false, "flags.exalted2e.-=committedMotes": null });
  });
  it("stack undo removes one stack's amount", async () => {
    const charm = fakeCharm({ flag: { personal: 0, peripheral: 7 }, keywords: ["Stackable"] });
    await reverseCharmRecord({ charmId: "c", ledger: { stackedOn: true, committed: { personal: 0, peripheral: 3 } } }, fakeActor(charm));
    expect(charm.update).toHaveBeenCalledWith({ "system.stackCount": 1, "flags.exalted2e.committedMotes": { personal: 0, peripheral: 4 } });
  });
  it("undoing a turn-off restores the released amount", async () => {
    const charm = fakeCharm({ active: false });
    await reverseCharmRecord({ charmId: "c", ledger: { toggledOff: true, releasedCommitted: { personal: 1, peripheral: 2 } } }, fakeActor(charm));
    expect(charm.update).toHaveBeenCalledWith({ "system.active": true, "flags.exalted2e.committedMotes": { personal: 1, peripheral: 2 } });
  });
});

describe("activateCharm wiring", () => {
  it("plans the commitment from the mote breakdown and writes it with the active toggle", () => {
    const src = read("module/documents/item.mjs");
    expect(src).toContain("planCommitmentOnActivate(");
    expect(src).toContain("breakdown: ledger.moteBreakdown");
    expect(src).toMatch(/"system\.active": !sys\.active, \.\.\._commitUpdate/);
  });
  it("recovery caps at effectiveMax", () => {
    expect(read("module/documents/actor.mjs")).toContain("moteData.effectiveMax ?? moteData.max");
    expect(read("module/hooks/ui-buttons.mjs")).toContain("peripheral?.effectiveMax");
  });
});
