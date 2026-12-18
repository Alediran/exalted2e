import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

// ── mocks for collaborators ──────────────────────────────────────────
vi.mock("../../module/ui/quickbar/dock-layout.mjs", () => ({
  applyDockLayout: (root, pieces) => root.replaceChildren(...pieces.flatMap(p => (p.tag === "frag" ? p.children : [p])))
}));
vi.mock("../../module/ui/quickbar/radial-layout.mjs", () => ({
  applyRadialLayout: (root, pieces, pinned) => { root._radialPinned = pinned; root.replaceChildren(...pieces.flatMap(p => (p.tag === "frag" ? p.children : [p]))); }
}));
let spellState = { visible: true, enabled: true };
vi.mock("../../module/ui/spell-cast-button.mjs", () => ({ computeSpellCastButtonState: () => spellState }));
let userActor = null;
vi.mock("../../module/helpers/targeting.mjs", () => ({ resolveUserActor: () => userActor }));
vi.mock("../../module/rolls/activation-ledger.mjs", () => ({ moteCostString: (c) => (c?.motes ? `${c.motes}m` : "") }));
const applyMassGuard = vi.fn();
vi.mock("../../module/combat/mass-guard.mjs", () => ({ applyMassGuard: (...a) => applyMassGuard(...a) }));
const flurryPrompt = vi.fn();
vi.mock("../../module/dialogs/flurry-declaration-dialog.mjs", () => ({ FlurryDeclarationDialog: { prompt: (...a) => flurryPrompt(...a) } }));
const castSpellFlow = vi.fn();
vi.mock("../../module/ui/cast-spell-flow.mjs", () => ({ castSpellFlow: (...a) => castSpellFlow(...a) }));
const clinchSub = vi.fn();
vi.mock("../../module/rolls/clinch.mjs", () => ({ applyClinchSubAction: (...a) => clinchSub(...a) }));

const { ActionQuickbar, ensureCombatHUD, ensureCombatHUDLeftColumn, finishTurnFor } = await import("../../module/ui/action-quickbar.mjs");

// ── fake DOM ─────────────────────────────────────────────────────────
class FakeEl {
  constructor(tag = "div") {
    this.tag = tag; this.children = []; this.parent = null; this.listeners = {}; this.dataset = {};
    this.hidden = false; this.disabled = false; this.style = {}; this.innerHTML = ""; this.textContent = "";
    this._classes = new Set(); this.id = ""; this.offsetWidth = 100;
    const self = this;
    this.classList = {
      add: (...c) => c.forEach(x => self._classes.add(x)),
      remove: (...c) => c.forEach(x => self._classes.delete(x)),
      toggle: (c, f) => { (f ?? !self._classes.has(c)) ? self._classes.add(c) : self._classes.delete(c); },
      contains: (c) => self._classes.has(c),
    };
  }
  set className(v) { this._classes = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get className() { return [...this._classes].join(" "); }
  _matches(sel) { return sel.split(".").filter(Boolean).every(c => this._classes.has(c)); }
  appendChild(c) { c.parent = this; this.children.push(c); return c; }
  insertBefore(c) { c.parent = this; this.children.unshift(c); return c; }
  replaceChildren(...n) { this.children = []; n.forEach(c => this.appendChild(c)); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(c => c !== this); }
  querySelectorAll(sel) {
    const out = [];
    const walk = (n) => { for (const c of n.children) { if (c._matches(sel)) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
  querySelector(sel) {
    if (sel.startsWith(":scope > ")) return this.children.find(c => c._matches(sel.slice(9))) ?? null;
    return this.querySelectorAll(sel)[0] ?? null;
  }
  contains(el) { let n = el; while (n) { if (n === this) return true; n = n.parent; } return false; }
  closest(sel) { let n = this; while (n) { if (n._matches(sel)) return n; n = n.parent; } return null; }
  getBoundingClientRect() { return { left: 100, width: 50, top: 500 }; }
  addEventListener(t, fn) { (this.listeners[t] ??= []).push(fn); }
  fire(t, ev = {}) { return Promise.all((this.listeners[t] ?? []).map(fn => fn({ currentTarget: this, target: this, stopPropagation() {}, ...ev }))); }
}

let doc, docListeners, prev;
beforeEach(() => {
  prev = { document: globalThis.document, window: globalThis.window, canvas: globalThis.canvas, combat: game.combat, user: game.user, settings: game.settings, i18n: game.i18n };
  docListeners = [];
  const body = new FakeEl("body");
  doc = {
    body,
    createElement: (t) => new FakeEl(t),
    createDocumentFragment: () => new FakeEl("frag"),
    getElementById: (id) => body.querySelectorAll("").find(() => false) ?? findById(body, id),
    addEventListener: (t, fn) => docListeners.push([t, fn]),
  };
  function findById(n, id) { for (const c of n.children) { if (c.id === id) return c; const r = findById(c, id); if (r) return r; } return null; }
  globalThis.document = doc;
  globalThis.window = { innerHeight: 800 };
  game.i18n = { localize: k => k, format: (k, d) => `${k}:${JSON.stringify(d)}` };
  game.user = { isGM: true };
  game.combat = null;
  game.settings = { get: (_s, k) => (k === "actionBarStyle" ? "dock" : []), register: vi.fn() };
  spellState = { visible: true, enabled: true };
  userActor = null;
  [applyMassGuard, flurryPrompt, castSpellFlow, clinchSub].forEach(m => m.mockReset());
  ui.notifications.warn.mockClear();
  ChatMessage.create.mockClear();
});
afterEach(() => {
  globalThis.document = prev.document; globalThis.window = prev.window; globalThis.canvas = prev.canvas;
  game.combat = prev.combat; game.user = prev.user; game.settings = prev.settings; game.i18n = prev.i18n;
});

const byKey = (bar, k) => bar._root.querySelectorAll(".qb-action").find(b => b.dataset.actionKey === k) ?? null;
function makeBar() { return new ActionQuickbar(); }
const weaponActor = (extra = {}) => ({ name: "Hero", id: "a1", system: { exaltType: "solar" }, items: [], effects: { get: () => null }, ...extra });
const combatant = (over = {}) => ({ id: "c1", actor: weaponActor(), initiative: 0, flags: { exalted2e: {} }, setFlag: vi.fn(), unsetFlag: vi.fn(), ...over });

describe("HUD containers", () => {
  it("ensureCombatHUD creates once and reuses; left column is created once", () => {
    const hud = ensureCombatHUD();
    expect(hud.id).toBe("ex2e-combat-hud");
    expect(ensureCombatHUD()).toBe(hud);
    const col = ensureCombatHUDLeftColumn();
    expect(col.classList.contains("ex2e-hud-left-col")).toBe(true);
    expect(ensureCombatHUDLeftColumn()).toBe(col);
  });
});

describe("outside click handling (constructor)", () => {
  it("closes the submenu on outside clicks but not on attack/cast buttons or inside the menu", () => {
    const bar = makeBar();
    const handler = docListeners.find(([t]) => t === "click")[1];
    bar._submenu.hidden = false;
    const inside = new FakeEl(); bar._submenu.appendChild(inside);
    handler({ target: inside });
    expect(bar._submenu.hidden).toBe(false);
    const atk = new FakeEl(); atk.classList.add("qb-attack");
    handler({ target: atk });
    expect(bar._submenu.hidden).toBe(false);
    const cast = new FakeEl(); cast.classList.add("qb-cast");
    handler({ target: cast });
    expect(bar._submenu.hidden).toBe(false);
    handler({ target: new FakeEl() });
    expect(bar._submenu.hidden).toBe(true);
  });

  it("closes an open radial popover on outside clicks, not on the more button or inside it", () => {
    const bar = makeBar();
    const handler = docListeners.find(([t]) => t === "click")[1];
    const radial = new FakeEl(); radial.classList.add("ex2e-action-radial", "open");
    bar._root.appendChild(radial);
    const insideR = new FakeEl(); radial.appendChild(insideR);
    handler({ target: insideR });
    expect(radial.classList.contains("open")).toBe(true);
    const more = new FakeEl(); more.classList.add("qb-more");
    handler({ target: more });
    expect(radial.classList.contains("open")).toBe(true);
    handler({ target: new FakeEl() });
    expect(radial.classList.contains("open")).toBe(false);
  });
});

describe("mass guard button", () => {
  it("is shown only to GMs in a started combat and replaces an existing button", () => {
    const bar = makeBar();
    bar._appendMassGuardButton();
    expect(bar._root.querySelector(".qb-mass-guard")).toBeNull();
    game.combat = { started: true, getFlag: () => "mass" };
    game.user = { isGM: false };
    bar._appendMassGuardButton();
    expect(bar._root.querySelector(".qb-mass-guard")).toBeNull();
    game.user = { isGM: true };
    bar._appendMassGuardButton();
    bar._appendMassGuardButton();
    expect(bar._root.querySelectorAll(".qb-mass-guard")).toHaveLength(1);
    expect(bar._root.querySelector(".qb-mass-guard").dataset.qbKey).toBe("massGuard");
  });

  it("click warns with no selection, otherwise applies the guard and repaints", async () => {
    const bar = makeBar();
    game.combat = { started: true, getFlag: () => "mass" };
    bar._appendMassGuardButton();
    const btn = bar._root.querySelector(".qb-mass-guard");
    globalThis.canvas = { tokens: { controlled: [] } };
    await btn.fire("click");
    expect(ui.notifications.warn).toHaveBeenCalledWith("EX2E.MassGuardNoSelection");
    expect(applyMassGuard).not.toHaveBeenCalled();

    const tokens = [{ id: "t" }];
    globalThis.canvas = { tokens: { controlled: tokens } };
    const refresh = vi.spyOn(bar, "refresh").mockImplementation(() => {});
    await btn.fire("click");
    expect(applyMassGuard).toHaveBeenCalledWith(game.combat, tokens);
    expect(refresh).toHaveBeenCalled();
  });
});

describe("render pieces", () => {
  it("pending indicator shows flurry or pending text", () => {
    const bar = makeBar();
    expect(bar._pendingIndicator(null, { speed: 5, dvPenalty: 2 }).textContent).toBe('EX2E.QuickbarFlurryLocked:{"speed":5,"dv":2}');
    expect(bar._pendingIndicator({ label: "Aim", speed: 3, dvPenalty: 1 }, null).textContent).toBe('EX2E.QuickbarPendingLabel:{"name":"Aim","speed":3,"dv":1}');
    expect(bar._pendingIndicator(null, null).textContent).toBe("");
  });

  it("attack/cast buttons disable with tooltips when nothing to use", () => {
    const bar = makeBar();
    const atk = bar._attackButton(weaponActor());
    expect(atk.disabled).toBe(true);
    expect(atk.title).toBe("EX2E.QuickbarNoEquipped");
    const cast = bar._castSpellButton(weaponActor());
    expect(cast.disabled).toBe(true);
    expect(cast.title).toBe("EX2E.QuickbarNoSpells");
    const castOk = bar._castSpellButton(weaponActor({ items: [{ type: "spell", name: "S", system: {} }] }));
    expect(castOk.disabled).toBe(false);
  });

  it("clinch controller section yields a label and four buttons with speeds in titles", () => {
    const bar = makeBar();
    const frag = bar._clinchControlSection({}, combatant(), {});
    expect(frag.children).toHaveLength(5);
    expect(frag.children[0].textContent).toBe("EX2E.QuickbarClinchSection");
    expect(frag.children.slice(1).map(b => b.dataset.clinchAction)).toEqual(["hold", "crush", "throw", "release"]);
    expect(frag.children[1].title).toBe("(3s)");
    expect(frag.children[4].title).toBeUndefined();
  });

  it("_render adds pending indicator and clinch section for a controller, and hides shapeshift for non-lunars", () => {
    const bar = makeBar();
    const cur = combatant({ flags: { exalted2e: { pendingAction: { label: "X", speed: 1, dvPenalty: 0 }, clinch: { role: "controller" } } } });
    bar._render({ combatants: { get: () => null } }, cur);
    expect(bar._root.querySelector(".qb-pending")).not.toBeNull();
    expect(bar._root.querySelectorAll(".qb-clinch")).toHaveLength(4);
    expect(byKey(bar, "shapeshift")).toBeNull();
    expect(bar._root.classList.contains("qb-style-dock")).toBe(true);
  });

  it("radial style passes pinned actions to the radial layout", () => {
    game.settings = { get: (_s, k) => (k === "actionBarStyle" ? "radial" : ["attack"]), register: vi.fn() };
    const bar = makeBar();
    bar._renderPassive(weaponActor());
    expect(bar._root.classList.contains("qb-style-radial")).toBe(true);
    expect(bar._root._radialPinned).toEqual(["attack"]);
  });

  it("held combatants show the lock indicator and a finish button that ends the turn", async () => {
    const bar = makeBar();
    const advance = vi.fn();
    const combat = { combatants: { get: () => ({ actor: { name: "Grappler" } }) }, advanceCurrentByTicks: advance };
    bar._renderHeld(combat, combatant(), { controllerCombatantId: "x" });
    expect(bar._root.querySelector(".qb-held-indicator").innerHTML).toContain("Grappler");
    await bar._root.querySelector(".qb-finish").fire("click");
    expect(advance).toHaveBeenCalledWith(1);
    bar._renderHeld({ combatants: { get: () => null }, advanceCurrentByTicks: advance }, combatant(), {});
    expect(bar._root.querySelector(".qb-held-indicator").innerHTML).toContain('"name":"?"');
  });
});

describe("_wire (active combatant bar)", () => {
  function wired(actorOver = {}) {
    const bar = makeBar();
    const actor = weaponActor({ system: { exaltType: "lunar" }, applyDVPenalty: vi.fn(), ...actorOver });
    const cur = combatant({ actor });
    const combat = { combatants: { get: () => null }, advanceCurrentByTicks: vi.fn() };
    bar._render(combat, cur);
    return { bar, actor, cur, combat };
  }

  it("attack and cast buttons toggle their submenus without bubbling", () => {
    const { bar, actor, cur } = wired();
    const atk = vi.spyOn(bar, "_toggleAttackSubmenu").mockImplementation(() => {});
    const cast = vi.spyOn(bar, "_toggleSpellsSubmenu").mockImplementation(() => {});
    const stop = vi.fn();
    const btnA = bar._root.querySelector(".qb-attack");
    btnA.fire("click", { stopPropagation: stop });
    expect(atk).toHaveBeenCalledWith(btnA, actor, cur);
    const btnC = bar._root.querySelector(".qb-cast");
    btnC.fire("click", { stopPropagation: stop });
    expect(cast).toHaveBeenCalledWith(btnC, actor);
    expect(stop).toHaveBeenCalledTimes(2);
  });

  it("action buttons route to _handleAction; move/dash add hover previews", () => {
    const { bar, actor, cur } = wired();
    const handle = vi.spyOn(bar, "_handleAction").mockImplementation(() => {});
    const show = vi.spyOn(bar, "_showMoveRange").mockImplementation(() => {});
    const hide = vi.spyOn(bar, "_hideMoveRange").mockImplementation(() => {});
    const move = byKey(bar, "move");
    const dash = byKey(bar, "dash");
    const other = byKey(bar, "shapeshift");
    move.fire("click");
    expect(handle).toHaveBeenCalledWith("move", actor, cur);
    move.fire("mouseenter"); dash.fire("mouseenter");
    expect(show).toHaveBeenCalledWith(actor, "move");
    expect(show).toHaveBeenCalledWith(actor, "dash");
    move.fire("mouseleave");
    expect(hide).toHaveBeenCalled();
    expect(other.listeners.mouseenter).toBeUndefined();
  });

  it("clinch buttons route to _handleClinchAction; real handler delegates to applyClinchSubAction", async () => {
    const bar = makeBar();
    const cur = combatant({ flags: { exalted2e: { clinch: { role: "controller" } } } });
    const combat = { combatants: { get: () => null } };
    bar._render(combat, cur);
    const crush = bar._root.querySelectorAll(".qb-clinch").find(b => b.dataset.clinchAction === "crush");
    await crush.fire("click");
    await new Promise(r => setTimeout(r, 0));
    expect(clinchSub.mock.calls[0][0]).toBe(combat);
    expect(clinchSub.mock.calls[0][1]).toBe(cur);
    expect(clinchSub.mock.calls[0][2]).toBe("crush");
  });

  it("finish button advances by 1 tick, by flurry speed, or by the pending action speed", async () => {
    const { bar, combat, cur } = wired();
    await bar._root.querySelector(".qb-finish").fire("click");
    expect(combat.advanceCurrentByTicks).toHaveBeenLastCalledWith(1);
    cur.flags.exalted2e.pendingAction = { speed: 4 };
    await finishTurnFor(combat, cur);
    expect(combat.advanceCurrentByTicks).toHaveBeenLastCalledWith(4);
    cur.flags.exalted2e.pendingAction = {};
    await finishTurnFor(combat, cur);
    expect(combat.advanceCurrentByTicks).toHaveBeenLastCalledWith(0);
    cur.flags.exalted2e.flurry = { speed: 7 };
    await finishTurnFor(combat, cur);
    expect(combat.advanceCurrentByTicks).toHaveBeenLastCalledWith(7);
  });

  it("flurry: cancelled prompt does nothing", async () => {
    const { bar, cur } = wired();
    flurryPrompt.mockResolvedValueOnce(null);
    await bar._root.querySelector(".qb-flurry").fire("click");
    expect(cur.setFlag).not.toHaveBeenCalled();
  });

  it("flurry: stamps flag, applies DV penalty AE, clears pending action and posts a card", async () => {
    const { bar, actor, cur } = wired();
    const effDelete = vi.fn();
    actor.effects = { get: () => ({ delete: effDelete }) };
    cur.flags.exalted2e.pendingAction = { dvEffectId: "e1" };
    flurryPrompt.mockResolvedValueOnce({ actions: [1, 2], count: 2, dicePenalty: 1, speed: 5, dvPenalty: 2 });
    await bar._root.querySelector(".qb-flurry").fire("click");
    expect(effDelete).toHaveBeenCalled();
    expect(cur.unsetFlag).toHaveBeenCalledWith("exalted2e", "pendingAction");
    expect(actor.applyDVPenalty).toHaveBeenCalledWith("flurry", 2, { label: 'EX2E.FlurryDvPenaltyLabel:{"n":2}' });
    expect(cur.setFlag).toHaveBeenCalledWith("exalted2e", "flurry", { actions: [1, 2], count: 2, dicePenalty: 1, speed: 5, dvPenalty: 0 + 2 });
    expect(foundry.applications.handlebars.renderTemplate.mock.calls.at(-1)[0]).toContain("flurry-declared.hbs");
    expect(ChatMessage.create).toHaveBeenCalledTimes(1);
  });

  it("flurry without DV penalty skips the AE", async () => {
    const { bar, actor } = wired();
    flurryPrompt.mockResolvedValueOnce({ actions: [], count: 1, dicePenalty: 0, speed: 3, dvPenalty: 0 });
    await bar._root.querySelector(".qb-flurry").fire("click");
    expect(actor.applyDVPenalty).not.toHaveBeenCalled();
  });

  it("_clearPendingAction only drops the flag when there is no DV effect id or effect", async () => {
    const { bar, actor, cur } = wired();
    await bar._clearPendingAction(actor, cur);
    expect(cur.unsetFlag).not.toHaveBeenCalled();
    cur.flags.exalted2e.pendingAction = {};
    await bar._clearPendingAction(actor, cur);
    expect(cur.unsetFlag).toHaveBeenCalledTimes(1);
    cur.flags.exalted2e.pendingAction = { dvEffectId: "missing" };
    await bar._clearPendingAction(actor, cur);
    expect(cur.unsetFlag).toHaveBeenCalledTimes(2);
  });
});

describe("spells submenu", () => {
  const spell = (name, over = {}) => ({ type: "spell", name, system: { tradition: "sorcery", circle: 1, cost: { motes: 5 }, ...over } });

  it("sorts spells by tradition, circle then name", () => {
    const bar = makeBar();
    const actor = weaponActor({ items: [spell("B", { circle: 2 }), spell("A", { circle: 2 }), spell("Z", { circle: 1 }), spell("N", { tradition: "necromancy" }), { type: "weapon", name: "x", system: {} }] });
    expect(bar._ownedSpells(actor).map(s => s.name)).toEqual(["N", "Z", "A", "B"]);
    expect(bar._ownedSpells(null)).toEqual([]);
  });

  it("rows show costs, cast on click, and are disabled with a tooltip when gated", async () => {
    const bar = makeBar();
    const actor = weaponActor({ items: [spell("Fire"), spell("Free", { cost: {} })] });
    const btn = new FakeEl();
    bar._toggleSpellsSubmenu(btn, actor);
    expect(bar._submenu.hidden).toBe(false);
    expect(bar._submenu.style.left).toBe("75px");
    expect(bar._submenu.style.bottom).toBe("306px");
    const [fire, free] = bar._submenu.children;
    expect(fire.innerHTML).toContain("5m");
    expect(free.innerHTML).toContain("—");
    await fire.fire("click");
    expect(castSpellFlow).toHaveBeenCalledWith(actor.items[0]);
    expect(bar._submenu.hidden).toBe(true);

    spellState = { visible: true, enabled: false, tooltip: "no motes" };
    bar._toggleSpellsSubmenu(btn, actor);
    expect(bar._submenu.children[0].disabled).toBe(true);
    expect(bar._submenu.children[0].dataset.tooltip).toBe("no motes");
    expect(bar._submenu.children[0].listeners.click).toBeUndefined();
    spellState = { visible: false, enabled: true };
    bar._hideSubmenu();
    bar._toggleSpellsSubmenu(btn, actor);
    expect(bar._submenu.children[0].dataset.tooltip).toBeUndefined();
  });

  it("toggles closed when open and does nothing without spells", () => {
    const bar = makeBar();
    const btn = new FakeEl();
    bar._toggleSpellsSubmenu(btn, weaponActor());
    expect(bar._submenu.hidden).toBe(true);
    const actor = weaponActor({ items: [spell("Fire")] });
    bar._toggleSpellsSubmenu(btn, actor);
    expect(bar._submenu.hidden).toBe(false);
    bar._toggleSpellsSubmenu(btn, actor);
    expect(bar._submenu.hidden).toBe(true);
  });
});

describe("passive render", () => {
  it("renders reference buttons; attack/cast need an actor; shapeshift works for lunars out of combat", () => {
    const bar = makeBar();
    const actor = weaponActor({ system: { exaltType: "lunar" } });
    bar._renderPassive(actor);
    expect(bar._root.querySelector(".qb-flurry")).toBeNull();
    expect(bar._root.querySelector(".qb-finish")).toBeNull();

    const atk = vi.spyOn(bar, "_toggleAttackSubmenu").mockImplementation(() => {});
    const cast = vi.spyOn(bar, "_toggleSpellsSubmenu").mockImplementation(() => {});
    const shape = vi.spyOn(bar, "_handleShapeshift").mockImplementation(() => {});
    const show = vi.spyOn(bar, "_showMoveRange").mockImplementation(() => {});
    const hide = vi.spyOn(bar, "_hideMoveRange").mockImplementation(() => {});
    const a = bar._root.querySelector(".qb-attack");
    a.fire("click");
    expect(atk).toHaveBeenCalledWith(a, actor, null);
    const c = bar._root.querySelector(".qb-cast");
    c.fire("click");
    expect(cast).toHaveBeenCalledWith(c, actor);
    byKey(bar, "shapeshift").fire("click");
    expect(shape).toHaveBeenCalledWith(actor, null, expect.objectContaining({ labelKey: expect.any(String) }));
    const mv = byKey(bar, "move");
    mv.fire("mouseenter"); mv.fire("mouseleave");
    expect(show).toHaveBeenCalledWith(actor, "move");
    expect(hide).toHaveBeenCalled();
  });

  it("with no actor the buttons are inert and non-lunars get no shapeshift", () => {
    const bar = makeBar();
    bar._renderPassive(null);
    const atk = vi.spyOn(bar, "_toggleAttackSubmenu").mockImplementation(() => {});
    const cast = vi.spyOn(bar, "_toggleSpellsSubmenu").mockImplementation(() => {});
    bar._root.querySelector(".qb-attack").fire("click");
    bar._root.querySelector(".qb-cast").fire("click");
    expect(atk).not.toHaveBeenCalled();
    expect(cast).not.toHaveBeenCalled();
    expect(byKey(bar, "shapeshift")).toBeNull();
    expect(byKey(bar, "move").listeners.mouseenter).toBeUndefined();
  });
});

describe("state routing and abort-only render", () => {
  it("renders passive using the resolved user actor when there is no active combatant", () => {
    const bar = makeBar();
    userActor = weaponActor();
    const passive = vi.spyOn(bar, "_renderPassive");
    bar._renderForState();
    expect(passive).toHaveBeenCalledWith(userActor);
    expect(bar._root.classList.contains("hidden")).toBe(false);
  });

  it("abortable mid-action shows the abort-only bar whose button aborts", async () => {
    const bar = makeBar();
    const cur = combatant({ initiative: 9, flags: { exalted2e: { committedAction: { abortable: true, label: "Aim" } } } });
    game.combat = { started: true, combatant: cur, currentTick: 3 };
    const abort = vi.spyOn(bar, "_handleAbort").mockResolvedValue(undefined);
    bar._renderForState();
    const btn = bar._root.querySelector(".qb-abort");
    expect(bar._root.querySelector(".qb-pending").textContent).toContain("EX2E.QuickbarInProgressLabel");
    await btn.fire("click");
    expect(abort).toHaveBeenCalledWith(cur, cur.flags.exalted2e.committedAction);
  });

  it("non-abortable mid-action, acted, and free states choose passive/passive/full bars", () => {
    const bar = makeBar();
    const passive = vi.spyOn(bar, "_renderPassive");
    const full = vi.spyOn(bar, "_render");
    game.combat = { started: true, combatant: combatant({ initiative: 9 }), currentTick: 3 };
    bar._renderForState();
    expect(passive).toHaveBeenCalledTimes(1);
    game.combat = { started: true, combatant: combatant({ flags: { exalted2e: { actedThisTick: true } } }), currentTick: 3 };
    bar._renderForState();
    expect(passive).toHaveBeenCalledTimes(2);
    game.combat = { started: true, combatant: combatant(), currentTick: 3, combatants: { get: () => null } };
    bar._renderForState();
    expect(full).toHaveBeenCalledTimes(1);
  });

  it("non-owner players see the passive bar", () => {
    const bar = makeBar();
    game.user = { isGM: false };
    const cur = combatant({ actor: weaponActor({ testUserPermission: () => false }) });
    game.combat = { started: true, combatant: cur, currentTick: 0 };
    const passive = vi.spyOn(bar, "_renderPassive");
    bar._renderForState();
    expect(passive).toHaveBeenCalled();
  });

  it("_hide hides the root and submenu", () => {
    const bar = makeBar();
    bar._submenu.hidden = false;
    bar._hide();
    expect(bar._root.classList.contains("hidden")).toBe(true);
    expect(bar._submenu.hidden).toBe(true);
  });
});
