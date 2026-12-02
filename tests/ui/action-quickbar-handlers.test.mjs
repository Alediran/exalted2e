import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

const rollAttack = vi.fn();
vi.mock("../../module/rolls/exalted-roll.mjs", () => ({ ExaltedRoll: { rollAttack: (...a) => rollAttack(...a) } }));
const dispatchAbort = vi.fn();
vi.mock("../../module/combat/multi-tick.mjs", () => ({ dispatchAbort: (...a) => dispatchAbort(...a) }));

const { ActionQuickbar } = await import("../../module/ui/action-quickbar.mjs");

function fakeSubmenu() {
  return {
    hidden: true, style: {}, offsetWidth: 80, children: [],
    replaceChildren(...n) { this.children = n; },
  };
}
function fakeRow() {
  return { classList: { add() {} }, listeners: {}, type: "", innerHTML: "", addEventListener(t, fn) { this.listeners[t] = fn; } };
}
function makeBar() {
  const bar = Object.create(ActionQuickbar.prototype);
  bar._submenu = fakeSubmenu();
  bar._moveOverlay = null;
  bar._moveOverlayPending = null;
  return bar;
}
const weapon = (id, name, equipped, modes) => ({ id, name, type: "weapon", system: { equipped, modes } });

let prev;
beforeEach(() => {
  prev = { document: globalThis.document, window: globalThis.window, canvas: globalThis.canvas, PIXI: globalThis.PIXI, raf: globalThis.requestAnimationFrame, combat: game.combat, actors: game.actors, user: game.user, i18n: game.i18n };
  globalThis.document = { createElement: () => fakeRow() };
  globalThis.window = { innerHeight: 700 };
  game.i18n = { localize: k => k, format: (k, d) => `${k}:${JSON.stringify(d)}` };
  game.user = { targets: { first: () => null } };
  rollAttack.mockReset(); dispatchAbort.mockReset();
  ChatMessage.create.mockClear();
  foundry.applications.handlebars.renderTemplate.mockClear();
});
afterEach(() => {
  globalThis.document = prev.document; globalThis.window = prev.window; globalThis.canvas = prev.canvas; globalThis.PIXI = prev.PIXI;
  globalThis.requestAnimationFrame = prev.raf;
  game.combat = prev.combat; game.actors = prev.actors; game.user = prev.user; game.i18n = prev.i18n;
});

describe("_equippedModes", () => {
  it("lists only equipped weapon modes with composed labels and speed fallbacks", () => {
    const bar = makeBar();
    const actor = { items: [
      weapon("w1", "Sword", true, [{ name: "Slash", speed: 4 }, { name: "Stab", effectiveSpeed: 3, speed: 9 }]),
      weapon("w2", "Dagger", true, [{ name: "Cut" }]),
      weapon("w3", "Spear", false, [{ name: "Thrust" }]),
      weapon("w4", "Bare", true, undefined),
      { type: "armor", system: { equipped: true } },
    ] };
    expect(bar._equippedModes(actor)).toEqual([
      { weaponId: "w1", modeIndex: 0, label: "Sword — Slash", speed: 4, dvMod: 1 },
      { weaponId: "w1", modeIndex: 1, label: "Sword — Stab", speed: 3, dvMod: 1 },
      { weaponId: "w2", modeIndex: 0, label: "Dagger", speed: 5, dvMod: 1 },
    ]);
    expect(bar._equippedModes(null)).toEqual([]);
  });
});

describe("_vehicleModes", () => {
  const vehicle = { id: "v1", name: "Trike", type: "vehicle", items: [
    weapon("vw1", "Gun", true, [{ name: "Burst", speed: 6 }, { name: "Single" }]),
    weapon("vw2", "Ram", true, [{ name: "Smash", effectiveSpeed: 2 }]),
    weapon("vw3", "Off", false, [{ name: "x" }]),
    { type: "armor", system: {} },
  ] };
  it("returns [] without a mount, missing vehicle or a non-vehicle", () => {
    const bar = makeBar();
    expect(bar._vehicleModes(null)).toEqual([]);
    expect(bar._vehicleModes({ actor: { flags: {} } })).toEqual([]);
    game.actors = { get: () => undefined };
    expect(bar._vehicleModes({ actor: { flags: { exalted2e: { mountedOn: { vehicleActorId: "v1" } } } } })).toEqual([]);
    game.actors = { get: () => ({ type: "npc" }) };
    expect(bar._vehicleModes({ actor: { flags: { exalted2e: { mountedOn: { vehicleActorId: "v1" } } } } })).toEqual([]);
  });
  it("lists the mounted vehicle's equipped weapon modes tagged with the vehicle", () => {
    const bar = makeBar();
    game.actors = { get: (id) => (id === "v1" ? vehicle : undefined) };
    const modes = bar._vehicleModes({ actor: { flags: { exalted2e: { mountedOn: { vehicleActorId: "v1" } } } } });
    expect(modes.map(m => m.label)).toEqual(["[Trike] Gun — Burst", "[Trike] Gun — Single", "[Trike] Ram"]);
    expect(modes.every(m => m.vehicleActorId === "v1" && m.dvMod === 1)).toBe(true);
    expect(modes.map(m => m.speed)).toEqual([6, 5, 2]);
  });
});

describe("_toggleAttackSubmenu", () => {
  const btn = { getBoundingClientRect: () => ({ left: 200, width: 60, top: 400 }) };
  const actor = { items: [weapon("w1", "Sword", true, [{ name: "Slash", speed: 4 }])] };

  it("builds one row per mode, positions the popover above the button and opens it", () => {
    const bar = makeBar();
    game.actors = { get: () => undefined };
    bar._toggleAttackSubmenu(btn, actor, null);
    expect(bar._submenu.hidden).toBe(false);
    expect(bar._submenu.children).toHaveLength(1);
    expect(bar._submenu.children[0].innerHTML).toContain("Sword");
    expect(bar._submenu.children[0].innerHTML).toContain("Spd 4");
    expect(bar._submenu.style.left).toBe("190px");
    expect(bar._submenu.style.bottom).toBe("306px");
  });

  it("row click closes the menu and fires the attack for that mode", () => {
    const bar = makeBar();
    const attack = vi.spyOn(bar, "_handleAttack").mockResolvedValue(undefined);
    bar._toggleAttackSubmenu(btn, actor, null);
    const stop = vi.fn();
    bar._submenu.children[0].listeners.click({ stopPropagation: stop });
    expect(stop).toHaveBeenCalled();
    expect(bar._submenu.hidden).toBe(true);
    expect(attack).toHaveBeenCalledWith(expect.objectContaining({ weaponId: "w1", modeIndex: 0 }), actor, null);
  });

  it("closes when already open; no-ops with no modes; left is clamped to 8px", () => {
    const bar = makeBar();
    bar._submenu.hidden = false;
    bar._toggleAttackSubmenu(btn, actor, null);
    expect(bar._submenu.hidden).toBe(true);
    bar._toggleAttackSubmenu(btn, { items: [] }, null);
    expect(bar._submenu.hidden).toBe(true);
    bar._submenu.offsetWidth = 1000;
    bar._toggleAttackSubmenu(btn, actor, null);
    expect(bar._submenu.style.left).toBe("8px");
  });

  it("_hideSubmenu tolerates a missing submenu", () => {
    const bar = makeBar();
    bar._submenu = null;
    expect(() => bar._hideSubmenu()).not.toThrow();
  });
});

describe("_handleAttack", () => {
  const mode = { weaponId: "w1", modeIndex: 1, label: "Sword", speed: 4, dvMod: 1, vehicleActorId: "v9" };
  const currentOf = (flags = {}) => ({ flags: { exalted2e: flags }, setFlag: vi.fn(), unsetFlag: vi.fn() });

  it("passive: rolls the attack without any combatant bookkeeping", async () => {
    const bar = makeBar();
    const actor = { system: {}, applyDVPenalty: vi.fn() };
    await bar._handleAttack(mode, actor, null);
    expect(rollAttack).toHaveBeenCalledWith(actor, "w1", { modeIndex: 1, weaponActorId: "v9" });
    expect(actor.applyDVPenalty).not.toHaveBeenCalled();
  });

  it("in combat: applies DV penalty, stamps pendingAction (speed reduced, min 1), then rolls", async () => {
    const bar = makeBar();
    const actor = { system: { bonuses: { speedReduction: 10 } }, applyDVPenalty: vi.fn().mockResolvedValue({ id: "ae1" }) };
    const cur = currentOf();
    await bar._handleAttack(mode, actor, cur);
    expect(actor.applyDVPenalty).toHaveBeenCalledWith("attack", 1, { label: 'EX2E.QuickbarActionDvLabel:{"name":"Sword"}' });
    expect(cur.setFlag).toHaveBeenCalledWith("exalted2e", "pendingAction", {
      actionKey: "attack", label: "Sword", speed: 1, dvPenalty: 1, abortable: false, weaponId: "w1", modeIndex: 1, dvEffectId: "ae1"
    });
    expect(rollAttack).toHaveBeenCalled();
  });

  it("zero DV mode skips the penalty; captures the target actor id after the roll", async () => {
    const bar = makeBar();
    const actor = { system: {}, applyDVPenalty: vi.fn() };
    const cur = currentOf({ pendingAction: { actionKey: "attack" } });
    game.user = { targets: { first: () => ({ actor: { id: "tgt" } }) } };
    await bar._handleAttack({ ...mode, dvMod: 0 }, actor, cur);
    expect(actor.applyDVPenalty).not.toHaveBeenCalled();
    expect(cur.setFlag).toHaveBeenLastCalledWith("exalted2e", "pendingAction", { actionKey: "attack", targetActorId: "tgt" });
  });
});

describe("_handleAction (generic path)", () => {
  const currentOf = () => ({ flags: { exalted2e: {} }, setFlag: vi.fn(), unsetFlag: vi.fn() });

  it("unknown keys do nothing", async () => {
    const bar = makeBar();
    const cur = currentOf();
    await bar._handleAction("nonsense", {}, cur);
    expect(cur.setFlag).not.toHaveBeenCalled();
  });

  it("stamps pendingAction, applies sticky DV penalty for abortable actions and posts a card", async () => {
    const bar = makeBar();
    const actor = { name: "Hero", applyDVPenalty: vi.fn().mockResolvedValue({ id: "dv1" }) };
    const cur = currentOf();
    await bar._handleAction("simpleCharm", actor, cur);
    expect(actor.applyDVPenalty).toHaveBeenCalledWith("simpleCharm", 1, { label: 'EX2E.QuickbarActionDvLabel:{"name":"EX2E.ActionSimple"}', sticky: false });
    expect(cur.setFlag).toHaveBeenCalledWith("exalted2e", "pendingAction", {
      actionKey: "simpleCharm", label: "EX2E.ActionSimple", speed: 6, dvPenalty: 1, abortable: false, dvEffectId: "dv1"
    });
    expect(foundry.applications.handlebars.renderTemplate.mock.calls[0][1]).toEqual({ actorName: "Hero", label: "EX2E.ActionSimple", speed: 6, dvPenalty: 1 });
    expect(ChatMessage.create).toHaveBeenCalledTimes(1);
  });

  it("zero-DV abortable action (guard) skips the penalty and is flagged abortable", async () => {
    const bar = makeBar();
    const actor = { name: "Hero", applyDVPenalty: vi.fn() };
    const cur = currentOf();
    await bar._handleAction("guard", actor, cur);
    expect(actor.applyDVPenalty).not.toHaveBeenCalled();
    expect(cur.setFlag.mock.calls[0][2]).toMatchObject({ actionKey: "guard", abortable: true, dvEffectId: null });
  });

  it("dispatches shapeshift, rise, aim and coordinate to their dedicated handlers", async () => {
    const bar = makeBar();
    const spies = Object.fromEntries(["_handleShapeshift", "_handleRise", "_handleAim", "_handleCoordinate"].map(n => [n, vi.spyOn(bar, n).mockResolvedValue(undefined)]));
    const actor = {}; const cur = {};
    await bar._handleAction("shapeshift", actor, cur);
    await bar._handleAction("rise", actor, cur);
    await bar._handleAction("aim", actor, cur);
    await bar._handleAction("coordinate", actor, cur);
    for (const s of Object.values(spies)) expect(s).toHaveBeenCalledTimes(1);
    expect(spies._handleAim.mock.calls[0][2]).toMatchObject({ abortable: true });
  });
});

describe("_handleAbort", () => {
  const committed = { label: "Aim", speed: 3, dvPenalty: 1, abortable: true };
  it("does nothing without an actor", async () => {
    const bar = makeBar();
    await bar._handleAbort({ actor: null }, committed);
    expect(dispatchAbort).not.toHaveBeenCalled();
  });

  it("marks the action aborted, snaps initiative to the current tick, clears multi-tick flag when asked, posts a card", async () => {
    const bar = makeBar();
    game.combat = { currentTick: 12 };
    dispatchAbort.mockResolvedValueOnce({ clearAction: true });
    const cur = { actor: { name: "Hero" }, update: vi.fn() };
    await bar._handleAbort(cur, committed);
    expect(cur.update).toHaveBeenCalledWith({
      "flags.exalted2e.committedAction": { ...committed, aborted: true },
      initiative: 12,
      "flags.exalted2e.-=multiTickAction": null
    });
    expect(foundry.applications.handlebars.renderTemplate.mock.calls[0][1]).toMatchObject({ actorName: "Hero", speed: 3, dvPenalty: 1 });
    expect(ChatMessage.create).toHaveBeenCalled();
  });

  it("keeps the multi-tick flag and omits initiative without a combat; defaults missing fields", async () => {
    const bar = makeBar();
    game.combat = null;
    dispatchAbort.mockResolvedValueOnce({ clearAction: false });
    const cur = { actor: { name: "Hero" }, update: vi.fn() };
    await bar._handleAbort(cur, {});
    expect(cur.update).toHaveBeenCalledWith({ "flags.exalted2e.committedAction": { aborted: true } });
    expect(foundry.applications.handlebars.renderTemplate.mock.calls[0][1]).toMatchObject({ speed: 0, dvPenalty: 0 });
  });
});

describe("move range preview", () => {
  class Graphics {
    constructor() { this.calls = []; this.position = { set: (x, y) => { this.pos = [x, y]; } }; this.destroyed = false; }
    lineStyle(...a) { this.calls.push(["line", ...a]); }
    beginFill(...a) { this.calls.push(["fill", ...a]); }
    drawCircle(...a) { this.calls.push(["circle", ...a]); }
    endFill() {}
    destroy() { this.destroyed = true; }
  }
  const actorWithToken = (sys = { attributes: { dexterity: { value: 4 } } }) => ({ system: sys, getActiveTokens: () => [{ center: { x: 50, y: 60 } }] });
  let added;
  beforeEach(() => {
    added = [];
    globalThis.PIXI = { Graphics };
    globalThis.requestAnimationFrame = (fn) => fn();
    globalThis.canvas = { ready: true, scene: { grid: { size: 100 } }, interface: { addChild: (g) => added.push(g) } };
  });

  it("does nothing when the canvas isn't ready, has no scene, or the actor has no token", async () => {
    const bar = makeBar();
    globalThis.canvas = { ready: false };
    await bar._showMoveRange(actorWithToken(), "move");
    globalThis.canvas = { ready: true, scene: null };
    await bar._showMoveRange(actorWithToken(), "move");
    globalThis.canvas = { ready: true, scene: { grid: { size: 100 } } };
    await bar._showMoveRange({ system: {}, getActiveTokens: () => [] }, "move");
    await bar._showMoveRange(null, "move");
    expect(bar._moveOverlay).toBeNull();
  });

  it("draws a circle of Dex yards for Move, Dex+3 for Dash, honouring derived movement/dash", async () => {
    const bar = makeBar();
    await bar._showMoveRange(actorWithToken(), "move");
    expect(added[0].calls.find(c => c[0] === "circle")).toEqual(["circle", 0, 0, 400]);
    expect(added[0].pos).toEqual([50, 60]);
    expect(bar._moveOverlay).toBe(added[0]);
    expect(added[0].calls.find(c => c[0] === "line")[2]).toBe(0xffe066);
    await bar._showMoveRange(actorWithToken(), "dash");
    expect(added[0].destroyed).toBe(true);
    expect(added[1].calls.find(c => c[0] === "circle")[3]).toBe(700);
    expect(added[1].calls.find(c => c[0] === "line")[2]).toBe(0xf0a500);
    await bar._showMoveRange(actorWithToken({ movement: 2, dash: 9, attributes: {} }), "move");
    expect(added[2].calls.find(c => c[0] === "circle")[3]).toBe(200);
    await bar._showMoveRange(actorWithToken({ movement: 2, dash: 9, attributes: {} }), "dash");
    expect(added[3].calls.find(c => c[0] === "circle")[3]).toBe(900);
  });

  it("zero distance draws nothing", async () => {
    const bar = makeBar();
    await bar._showMoveRange(actorWithToken({ attributes: {}, movement: 0 }), "move");
    expect(added).toHaveLength(0);
  });

  it("a superseded preview (pending token replaced during the frame wait) is dropped", async () => {
    const bar = makeBar();
    globalThis.requestAnimationFrame = (fn) => { bar._moveOverlayPending = null; fn(); };
    await bar._showMoveRange(actorWithToken(), "move");
    expect(added).toHaveLength(0);
  });

  it("destroys the graphic when the interface layer is gone", async () => {
    const bar = makeBar();
    let created;
    globalThis.PIXI = { Graphics: class extends Graphics { constructor() { super(); created = this; } } };
    globalThis.canvas = { ready: true, scene: { grid: { size: 10 } }, interface: null };
    // interface disappears between the first check and the add
    await bar._showMoveRange(actorWithToken(), "move");
    expect(created.destroyed).toBe(true);
    expect(bar._moveOverlay).toBeNull();
  });

  it("_hideMoveRange removes and destroys the overlay and clears pending", () => {
    const bar = makeBar();
    const parent = { removeChild: vi.fn() };
    const gfx = { parent, destroy: vi.fn() };
    bar._moveOverlay = gfx; bar._moveOverlayPending = Symbol("x");
    bar._hideMoveRange();
    expect(parent.removeChild).toHaveBeenCalledWith(gfx);
    expect(gfx.destroy).toHaveBeenCalled();
    expect(bar._moveOverlay).toBeNull();
    expect(bar._moveOverlayPending).toBeNull();
    bar._moveOverlay = { parent: null, destroy: vi.fn() };
    expect(() => bar._hideMoveRange()).not.toThrow();
  });
});
