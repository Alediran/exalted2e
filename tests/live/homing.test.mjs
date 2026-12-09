import { describe, it, expect } from "vitest";
import { canHoming } from "../../module/live/homing.mjs";
import { UndoTracker } from "../../module/live/undo-tracker.mjs";

const homing = { attackerId: "a1", weaponId: "w1", modeIndex: 0, targetId: "t1" };
const entry = { id: "e1", homing };
const actors = new Map([["a1", { testUserPermission: (u, lvl) => u.id === "owner" && lvl === "OWNER" }]]);

describe("canHoming", () => {
  it("is false when the entry has no homing data", () => {
    expect(canHoming({ id: "e1", homing: null }, { user: { isGM: true }, actors })).toBe(false);
    expect(canHoming(null, { user: { isGM: true }, actors })).toBe(false);
  });
  it("lets a GM fire it", () => {
    expect(canHoming(entry, { user: { id: "gm", isGM: true }, actors })).toBe(true);
  });
  it("lets an owner of the attacker fire it, and nobody else", () => {
    expect(canHoming(entry, { user: { id: "owner", isGM: false }, actors })).toBe(true);
    expect(canHoming(entry, { user: { id: "other", isGM: false }, actors })).toBe(false);
  });
  it("is false for a missing attacker actor", () => {
    expect(canHoming({ id: "e1", homing: { ...homing, attackerId: "zz" } }, { user: { id: "owner", isGM: false }, actors })).toBe(false);
  });
  it("is false once the tracker says it was used, even for a GM", () => {
    const tracker = new UndoTracker();
    expect(canHoming(entry, { user: { id: "gm", isGM: true }, actors, tracker })).toBe(true);
    tracker.mark("e1");
    expect(canHoming(entry, { user: { id: "gm", isGM: true }, actors, tracker })).toBe(false);
  });
});

// ── Single-fire claim, held on the active GM ───────────────────────────────
import { vi } from "vitest";
import { createHomingClaims } from "../../module/live/homing-claim.mjs";

/** Two or more clients on one fake socket. emit delivers to `recipients` (or everyone else) after a tick. */
function network(ids) {
  const clients = new Map();
  const make = (id, activeGM, opts = {}) => {
    const sent = [];
    const c = createHomingClaims({
      selfId: id, activeGM: () => activeGM, timeoutMs: opts.timeoutMs ?? 50,
      emit: (msg, { recipients } = {}) => {
        sent.push(msg);
        for (const [rid, other] of clients) {
          if (rid === id) continue;
          if (recipients && !recipients.includes(rid)) continue;
          Promise.resolve().then(() => other.receive(msg));
        }
      },
    });
    c.sent = sent;
    clients.set(id, c);
    return c;
  };
  return { make, clients };
}
const gmUser = { id: "gm" };

describe("homing claims", () => {
  it("grants the first click and denies the second, from two players at once", async () => {
    const net = network();
    const gm = net.make("gm", gmUser);
    const p1 = net.make("p1", gmUser);
    const p2 = net.make("p2", gmUser);
    const [a, b] = await Promise.all([p1.claim("e1"), p2.claim("e1")]);
    expect([a, b].filter(Boolean)).toHaveLength(1);
    expect(gm.sent.map(m => m.granted)).toHaveLength(2);
  });
  it("the GM claims locally with no message, and then denies a player", async () => {
    const net = network();
    const gm = net.make("gm", gmUser);
    const p1 = net.make("p1", gmUser);
    expect(await gm.claim("e1")).toBe(true);
    expect(gm.sent).toEqual([]);
    expect(await p1.claim("e1")).toBe(false);
  });
  it("different entries do not block each other", async () => {
    const net = network();
    net.make("gm", gmUser);
    const p1 = net.make("p1", gmUser);
    expect(await p1.claim("e1")).toBe(true);
    expect(await p1.claim("e2")).toBe(true);
    expect(await p1.claim("e1")).toBe(false);
  });
  it("sends the request only to the active GM, tagged with the clicker", async () => {
    const net = network();
    net.make("gm", gmUser);
    const p1 = net.make("p1", gmUser);
    const emit = vi.fn();
    const solo = createHomingClaims({ selfId: "p9", activeGM: () => gmUser, emit, timeoutMs: 5 });
    await solo.claim("e1");
    expect(emit).toHaveBeenCalledWith(expect.objectContaining({ action: "live", kind: "homingClaim", entryId: "e1", fromUserId: "p9" }), { recipients: ["gm"] });
    await p1.claim("x");
  });
  it("falls back to granted with no active GM", async () => {
    const net = network();
    const p1 = net.make("p1", null);
    expect(await p1.claim("e1")).toBe(true);
    expect(p1.sent).toEqual([]);
  });
  it("falls back to granted when the GM never answers", async () => {
    const net = network();
    const p1 = net.make("p1", gmUser, { timeoutMs: 5 });   // no gm client on the network
    expect(await p1.claim("e1")).toBe(true);
  });
  it("ignores replies meant for someone else and unrelated messages", async () => {
    const net = network();
    const p1 = net.make("p1", gmUser, { timeoutMs: 5 });
    p1.receive({ action: "live", kind: "homingClaimResult", requestId: "zz", targetUserId: "other", granted: false });
    p1.receive({ action: "other" });
    p1.receive(null);
    expect(await p1.claim("e1")).toBe(true);
  });
  it("reset forgets the claims", async () => {
    const net = network();
    const gm = net.make("gm", gmUser);
    expect(await gm.claim("e1")).toBe(true);
    gm.reset();
    expect(await gm.claim("e1")).toBe(true);
  });
});
