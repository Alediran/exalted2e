// tests/live/gmpool-start.test.mjs
import { describe, it, expect } from "vitest";
import { gmPoolRecipients, ephemeralGmPoolSupport } from "../../module/live/gmpool-start.mjs";

const users = [
  { id: "gm", name: "GM", isGM: true, active: true },
  { id: "p1", name: "P1", isGM: false, active: true },
  { id: "p2", name: "P2", isGM: false, active: true },
  { id: "p3", name: "P3", isGM: false, active: false },
];

describe("gmPoolRecipients", () => {
  it("without a list, every connected non-GM user", () => {
    expect(gmPoolRecipients({ users, actorIds: undefined, ownsAny: () => false }).map(u => u.id)).toEqual(["p1", "p2"]);
  });
  it("with an empty list it behaves as no list (the card lets anyone roll)", () => {
    expect(gmPoolRecipients({ users, actorIds: [], ownsAny: () => false }).map(u => u.id)).toEqual(["p1", "p2"]);
  });
  it("with a list, only connected non-GM owners of a listed actor", () => {
    expect(gmPoolRecipients({ users, actorIds: ["a1"], ownsAny: u => u.id === "p2" || u.id === "p3" || u.id === "gm" }).map(u => u.id)).toEqual(["p2"]);
  });
});

describe("ephemeralGmPoolSupport", () => {
  it("is supported with a recipient", () => {
    expect(ephemeralGmPoolSupport({ recipientCount: 1 })).toEqual({ supported: true, reasons: [] });
  });
  it("falls back with nobody to ask", () => {
    expect(ephemeralGmPoolSupport({ recipientCount: 0 })).toEqual({ supported: false, reasons: ["no-recipients"] });
  });
});
