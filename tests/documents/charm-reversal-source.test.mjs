// tests/documents/charm-reversal-source.test.mjs
// reverseCharmRecord touches Foundry documents, so Vitest pins the source and the wiring.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = rel => fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");

describe("charm reversal", () => {
  it("exports reverseCharmRecord, which refunds the ledger and undoes the toggle", () => {
    const src = read("module/documents/charm-reversal.mjs");
    expect(src).toMatch(/export async function reverseCharmRecord\(/);
    expect(src).toContain("planLedgerRefund");
    expect(src).toContain("ledger.stackedOn");
    expect(src).toContain("_removeCharmWeaponArtifacts");
  });
  it("the Reverse button handler uses it and no longer holds the refund code", () => {
    const src = read("module/hooks/chat-cards.mjs");
    expect(src).toContain("reverseCharmRecord(");
    const start = src.indexOf('.btn-reverse-charm")?.addEventListener');
    const end = src.indexOf("Retire the button on subsequent renders");
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    expect(src.slice(start, end)).not.toContain("planLedgerRefund");
  });
});

import { needsArtifactTeardown } from "../../module/documents/charm-reversal.mjs";

describe("needsArtifactTeardown", () => {
  it("is true for a spawned weapon, a toggled-on charm, a Grant Background charm and a bound companion", () => {
    expect(needsArtifactTeardown({ spawnedWeapon: true }, {})).toBe(true);
    expect(needsArtifactTeardown({ toggledOn: true }, {})).toBe(true);
    expect(needsArtifactTeardown({}, { grantsBackground: true })).toBe(true);
    expect(needsArtifactTeardown({}, { linksNpcCompanion: true })).toBe(true);
  });
  it("is false for a plain instant charm", () => {
    expect(needsArtifactTeardown({}, {})).toBe(false);
    expect(needsArtifactTeardown(undefined, undefined)).toBe(false);
  });
  it("reverseEntry calls the teardown through it", () => {
    expect(read("module/documents/charm-reversal.mjs")).toContain("needsArtifactTeardown(ledger, charm.system)");
  });
});
