import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

const quickbar = { refresh: vi.fn() };
const wheel = { refresh: vi.fn() };
const jbPanel = { refresh: vi.fn() };
vi.mock("../../module/ui/action-quickbar.mjs", () => ({ ActionQuickbar: { instance: quickbar } }));
vi.mock("../../module/ui/tick-wheel.mjs", () => ({ TickWheel: { instance: wheel } }));
vi.mock("../../module/ui/join-battle-panel.mjs", () => ({ JoinBattlePanel: { instance: jbPanel } }));
const glow = vi.fn();
vi.mock("../../module/ui/token-anima-glow.mjs", () => ({ refreshTokenAnimaGlow: (...a) => glow(...a) }));
const counterOpen = vi.fn();
vi.mock("../../module/dialogs/countermagic-dialog.mjs", () => ({ CountermagicDialog: { open: (...a) => counterOpen(...a) } }));
const massPrompt = vi.fn();
const heroPrompt = vi.fn();
vi.mock("../../module/apps/mass-combat-action-dialog.mjs", () => ({ MassCombatActionDialog: { prompt: (...a) => massPrompt(...a) } }));
vi.mock("../../module/apps/hero-mass-combat-dialog.mjs", () => ({ HeroMassCombatDialog: { prompt: (...a) => heroPrompt(...a) } }));
const gmPool = vi.fn();
vi.mock("../../module/hooks/chat-cards.mjs", () => ({ refreshGmPoolButtons: (...a) => gmPool(...a) }));
const handlers = { badgeText: vi.fn() };
vi.mock("../../module/config.mjs", () => ({
  EX2E: { multiTickHandlers: { custom: { getBadgeText: (a) => handlers.badgeText(a) }, aim: { badgeLabelKey: "EX2E.Aim" } } }
}));

const { registerCombatTrackerHooks, wireCombatHud } = await import("../../module/hooks/combat-hud.mjs");

// ── minimal DOM ──────────────────────────────────────────────────────
class FakeEl {
  constructor(tag = "div") {
    this.tag = tag; this.children = []; this.listeners = {}; this.dataset = {};
    this.className = ""; this.textContent = ""; this.innerHTML = ""; this.removed = false;
    this._classes = new Set(); this._q = {}; this._qa = {};
    this.classList = { add: (...c) => c.forEach(x => this._classes.add(x)) };
  }
  querySelector(sel) { return this._q[sel] ?? null; }
  querySelectorAll(sel) { return this._qa[sel] ?? []; }
  appendChild(c) { this.children.push(c); return c; }
  prepend(c) { this.children.unshift(c); }
  remove() { this.removed = true; }
  addEventListener(t, fn) { this.listeners[t] = fn; }
}

let hooks, prev;
function load(fn) {
  hooks = {};
  Hooks.on = vi.fn((name, cb) => { (hooks[name] ??= []).push(cb); });
  fn();
}
const asHtml = (el) => el;

beforeEach(() => {
  prev = { Hooks: Hooks.on, HTMLElement: globalThis.HTMLElement, document: globalThis.document, canvas: globalThis.canvas, i18n: game.i18n, user: game.user, canvasG: game.canvas, combat: game.combat, exalted2e: game.exalted2e };
  globalThis.HTMLElement = FakeEl;
  globalThis.document = { createElement: (t) => new FakeEl(t) };
  game.i18n = { localize: k => k, format: (k, d) => `${k}:${JSON.stringify(d)}` };
  game.user = { isGM: true, character: null };
  game.canvas = { tokens: { controlled: [] } };
  [quickbar, wheel, jbPanel].forEach(o => o.refresh.mockClear());
  glow.mockReset(); counterOpen.mockReset(); massPrompt.mockReset(); heroPrompt.mockReset(); gmPool.mockReset();
  ui.notifications.warn.mockClear(); ui.notifications.error.mockClear();
});
afterEach(() => {
  Hooks.on = prev.Hooks; globalThis.HTMLElement = prev.HTMLElement; globalThis.document = prev.document;
  globalThis.canvas = prev.canvas; game.i18n = prev.i18n; game.user = prev.user; game.canvas = prev.canvasG; game.combat = prev.combat; game.exalted2e = prev.exalted2e;
});

const cbt = (id, over = {}) => ({ id, flags: { exalted2e: {} }, actor: null, ...over });
const combatOf = (combatants) => ({ combatants: Object.assign([...combatants], { contents: combatants }) });

describe("registerCombatTrackerHooks: wiring", () => {
  it("registers three renderCombatTracker handlers", () => {
    load(registerCombatTrackerHooks);
    expect(hooks.renderCombatTracker).toHaveLength(3);
  });
  it("every handler ignores non-DOM html and missing combat", () => {
    load(registerCombatTrackerHooks);
    for (const h of hooks.renderCombatTracker) {
      expect(() => h({ viewed: null }, new FakeEl())).not.toThrow();
      expect(() => h({ viewed: combatOf([]) }, {})).not.toThrow();
      expect(() => h({ viewed: combatOf([]) }, null)).not.toThrow();
    }
  });
  it("unwraps jQuery-style html[0]", () => {
    load(registerCombatTrackerHooks);
    const el = new FakeEl();
    const btn = new FakeEl();
    el._qa["[data-action='previousRound'], [data-control='previousRound']"] = [btn];
    hooks.renderCombatTracker[0]({ viewed: combatOf([]) }, [el]);
    expect(btn.removed).toBe(true);
  });
});

describe("tracker handler 1: button stripping and multi-tick badge", () => {
  it("removes previous/next controls always, startCombat until all JB rolled", () => {
    load(registerCombatTrackerHooks);
    const el = new FakeEl();
    const mk = (a) => { const b = new FakeEl(); el._qa[`[data-action='${a}'], [data-control='${a}']`] = [b]; return b; };
    const nav = ["previousRound", "previousTurn", "nextTurn", "nextRound"].map(mk);
    const start = new FakeEl();
    const sel = "[data-action='startCombat'], [data-control='startCombat']";
    el._qa[sel] = [start];
    hooks.renderCombatTracker[0]({ viewed: combatOf([cbt("a", { flags: { exalted2e: { joinBattleSuccesses: 2 } } }), cbt("b")]) }, asHtml(el));
    expect(nav.every(b => b.removed)).toBe(true);
    expect(start.removed).toBe(true);

    const start2 = new FakeEl(); el._qa[sel] = [start2];
    hooks.renderCombatTracker[0]({ viewed: combatOf([cbt("a", { flags: { exalted2e: { joinBattleSuccesses: 2 } } })]) }, el);
    expect(start2.removed).toBe(false);

    const start3 = new FakeEl(); el._qa[sel] = [start3];
    hooks.renderCombatTracker[0]({ viewed: combatOf([]) }, el);
    expect(start3.removed).toBe(true);
  });

  it("falls back to iterating combatants when .contents is missing", () => {
    load(registerCombatTrackerHooks);
    const el = new FakeEl();
    const start = new FakeEl(); el._qa["[data-action='startCombat'], [data-control='startCombat']"] = [start];
    hooks.renderCombatTracker[0]({ viewed: { combatants: [cbt("a")] } }, el);
    expect(start.removed).toBe(true);
  });

  function badgeSetup(action, rowKey = '[data-combatant-id="c1"]', nameKey = ".token-name") {
    load(registerCombatTrackerHooks);
    const el = new FakeEl(), row = new FakeEl(), name = new FakeEl();
    el._q[rowKey] = row; row._q[nameKey] = name;
    const c = cbt("c1", { flags: { exalted2e: { multiTickAction: action } } });
    hooks.renderCombatTracker[0]({ viewed: combatOf([c]) }, el);
    return name;
  }

  it("uses a handler-provided badge text", () => {
    handlers.badgeText.mockReturnValue("Custom 1/2");
    const name = badgeSetup({ actionKey: "custom" });
    expect(name.children[0].textContent).toBe("Custom 1/2");
    expect(name.children[0]._classes.has("ex2e-mt-badge")).toBe(true);
  });
  it("default text uses handler label key and elapsed/total, falling back to generic label and 0/0", () => {
    const n1 = badgeSetup({ actionKey: "aim", ticksElapsed: 2, totalTicks: 3 });
    expect(n1.children[0].textContent).toBe('EX2E.MultiTickActionProgress:{"label":"EX2E.Aim","elapsed":2,"total":3}');
    const n2 = badgeSetup({ actionKey: "unknown" });
    expect(n2.children[0].textContent).toBe('EX2E.MultiTickActionProgress:{"label":"EX2E.MultiTickActionGeneric","elapsed":0,"total":0}');
  });
  it("falls back to data-id rows and .name elements; skips when row or name missing", () => {
    const n = badgeSetup({ actionKey: "aim" }, '[data-id="c1"]', ".name");
    expect(n.children).toHaveLength(1);
    load(registerCombatTrackerHooks);
    const el = new FakeEl();
    const c = cbt("c1", { flags: { exalted2e: { multiTickAction: { actionKey: "aim" } } } });
    expect(() => hooks.renderCombatTracker[0]({ viewed: combatOf([c]) }, el)).not.toThrow();
    const row = new FakeEl(); el._q['[data-combatant-id="c1"]'] = row;
    expect(() => hooks.renderCombatTracker[0]({ viewed: combatOf([c]) }, el)).not.toThrow();
    expect(row.children).toHaveLength(0);
  });
});

describe("tracker handler 2: countermagic button", () => {
  const sorcery = (extra = {}) => cbt("c1", { flags: { exalted2e: { multiTickAction: { actionKey: "sorcery", state: { circle: 2, spellName: "Fireball" }, ...extra } } } });
  function run(combatant, { gm = true, character = null, controlled = [], helpers } = {}) {
    load(registerCombatTrackerHooks);
    game.user = { isGM: gm, character };
    game.canvas = { tokens: { controlled } };
    game.exalted2e = { _countermagicHelpers: helpers };
    const el = new FakeEl(), row = new FakeEl();
    el._q['[data-combatant-id="c1"]'] = row;
    hooks.renderCombatTracker[1]({ viewed: combatOf([combatant]) }, el);
    return row;
  }

  it("adds a button to sorcery/necromancy rows; click opens the dialog with the controlled token's actor", async () => {
    const row = run(sorcery(), { controlled: [{ actor: { name: "Counter" } }] });
    const btn = row.children[0];
    expect(btn.className).toBe("ex2e-counter-spell-btn");
    expect(btn.dataset.combatantId).toBe("c1");
    expect(btn.title).toContain("Fireball");
    const ev = { preventDefault: vi.fn(), stopPropagation: vi.fn() };
    await btn.listeners.click(ev);
    expect(ev.preventDefault).toHaveBeenCalled();
    expect(counterOpen).toHaveBeenCalledWith({ type: "shaping", combatant: expect.objectContaining({ id: "c1" }) }, { name: "Counter" });
  });

  it("click without any actor warns instead of opening", async () => {
    const row = run(sorcery());
    await row.children[0].listeners.click({ preventDefault() {}, stopPropagation() {} });
    expect(ui.notifications.warn).toHaveBeenCalledWith("EX2E.CountermagicNoActor");
    expect(counterOpen).not.toHaveBeenCalled();
  });

  it("necromancy row is supported; other action keys and rows without actions are skipped", () => {
    expect(run(sorcery({ actionKey: "necromancy" })).children).toHaveLength(1);
    expect(run(sorcery({ actionKey: "aim" })).children).toHaveLength(0);
    expect(run(cbt("c1")).children).toHaveLength(0);
  });

  it("non-GM with a counter actor needs at least one eligible charm", () => {
    const actor = { name: "P" };
    const none = run(sorcery(), { gm: false, character: actor, helpers: { buildEligibleCharms: vi.fn().mockReturnValue([]) } });
    expect(none.children).toHaveLength(0);
    const buildEligible = vi.fn().mockReturnValue([{}]);
    const some = run({ ...sorcery({ actionKey: "necromancy" }) }, { gm: false, character: actor, helpers: { buildEligibleCharms: buildEligible } });
    expect(some.children).toHaveLength(1);
    expect(buildEligible).toHaveBeenCalledWith(actor, 2, "necromancy");
    const noHelper = run(sorcery(), { gm: false, character: actor, helpers: {} });
    expect(noHelper.children).toHaveLength(1);
  });

  it("defaults circle to 1 and skips rows that are not in the DOM", () => {
    const build = vi.fn().mockReturnValue([{}]);
    run(cbt("c1", { flags: { exalted2e: { multiTickAction: { actionKey: "sorcery" } } } }), { gm: false, character: {}, helpers: { buildEligibleCharms: build } });
    expect(build).toHaveBeenCalledWith({}, 1, "sorcery");
    load(registerCombatTrackerHooks);
    expect(() => hooks.renderCombatTracker[1]({ viewed: combatOf([sorcery()]) }, new FakeEl())).not.toThrow();
  });
});

describe("tracker handler 3: mass combat controls", () => {
  function run(combatant, rowSetup = (row) => {}) {
    load(registerCombatTrackerHooks);
    const el = new FakeEl(), row = new FakeEl(), controls = new FakeEl(), name = new FakeEl();
    row._q[".combatant-controls"] = controls; row._q[".token-name"] = name;
    rowSetup(row, controls, name);
    el._q[`[data-combatant-id="${combatant.id}"]`] = row;
    hooks.renderCombatTracker[2]({ viewed: combatOf([combatant]) }, el);
    return { row, controls, name };
  }
  const unit = (system = {}, flags = {}) => cbt("u1", { actor: { type: "unit", system }, flags: { exalted2e: flags } });

  it("unit: formation label, declare button, and hesitating badge", async () => {
    const { controls, name } = run(unit({ formation: "phalanx" }, { hesitating: true }));
    expect(name.children[0].className).toBe("ex2e-hesitating-badge");
    expect(controls.children[0].textContent).toBe("EX2E.FormationPhalanx");
    const btn = controls.children.at(-1);
    expect(btn.className).toBe("ex2e-declare-action-btn");
    await btn.listeners.click({ preventDefault() {}, stopPropagation() {} });
    expect(massPrompt).toHaveBeenCalledWith({ unitActor: expect.objectContaining({ type: "unit" }) });
  });

  it("unit formation defaults to unordered; no badge when not hesitating", () => {
    const { controls, name } = run(unit());
    expect(controls.children[0].textContent).toBe("EX2E.FormationUnordered");
    expect(name.children).toHaveLength(0);
  });

  it("unit with empty formation adds nothing further", () => {
    const { controls } = run(unit({ formation: "" }));
    expect(controls.children).toHaveLength(0);
  });

  it("unit declare errors are reported", async () => {
    massPrompt.mockRejectedValueOnce(new Error("x"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { controls } = run(unit({ formation: "line" }));
    await controls.children.at(-1).listeners.click({ preventDefault() {}, stopPropagation() {} });
    expect(ui.notifications.error).toHaveBeenCalledWith("EX2E.MassCombatActionError");
    err.mockRestore();
  });

  it("unit rows without a controls element still render the badge only", () => {
    load(registerCombatTrackerHooks);
    const el = new FakeEl(), row = new FakeEl(), name = new FakeEl();
    row._q[".name"] = name; el._q['[data-id="u1"]'] = row;
    expect(() => hooks.renderCombatTracker[2]({ viewed: combatOf([unit({ formation: "line" }, { hesitating: true })]) }, el)).not.toThrow();
    expect(name.children).toHaveLength(1);
  });

  it("non-unit actors get a hero actions button; errors are reported", async () => {
    const hero = cbt("h1", { actor: { type: "character" } });
    const { controls } = run(hero);
    const btn = controls.children[0];
    expect(btn.className).toBe("ex2e-hero-actions-btn");
    await btn.listeners.click({ preventDefault() {}, stopPropagation() {} });
    expect(heroPrompt).toHaveBeenCalledWith({ heroActor: { type: "character" } });

    heroPrompt.mockRejectedValueOnce(new Error("x"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const again = run(hero).controls.children[0];
    await again.listeners.click({ preventDefault() {}, stopPropagation() {} });
    expect(ui.notifications.error).toHaveBeenCalledWith("EX2E.HeroMassCombatActionError");
    err.mockRestore();
  });

  it("combatants without an actor or row get nothing", () => {
    const { controls } = run(cbt("n1"));
    expect(controls.children).toHaveLength(0);
    load(registerCombatTrackerHooks);
    expect(() => hooks.renderCombatTracker[2]({ viewed: combatOf([cbt("zz", { actor: { type: "character" } })]) }, new FakeEl())).not.toThrow();
  });
});

describe("wireCombatHud", () => {
  const HUD_HOOKS = ["updateCombat", "createCombat", "deleteCombat", "combatStart", "combatTurn", "createCombatant", "deleteCombatant", "updateCombatant", "createActiveEffect", "deleteActiveEffect", "updateItem", "createItem", "deleteItem"];

  it("refreshes immediately and registers every hud hook", () => {
    load(wireCombatHud);
    expect(quickbar.refresh).toHaveBeenCalledTimes(1);
    expect(wheel.refresh).toHaveBeenCalledTimes(1);
    expect(jbPanel.refresh).toHaveBeenCalledTimes(1);
    for (const h of HUD_HOOKS) expect(hooks[h], h).toBeDefined();
    hooks.combatTurn[0]();
    expect(quickbar.refresh).toHaveBeenCalledTimes(2);
    expect(jbPanel.refresh).toHaveBeenCalledTimes(2);
  });

  it("controlToken refreshes the hud and then the GM pool buttons on a microtask", async () => {
    load(wireCombatHud);
    hooks.controlToken[0]();
    expect(wheel.refresh).toHaveBeenCalledTimes(2);
    expect(gmPool).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(gmPool).toHaveBeenCalledTimes(1);
  });

  describe("token rings", () => {
    const ringToken = (id) => ({ id, ring: { visible: null } });
    function fire(combat, tokens, ready = true) {
      globalThis.canvas = { ready, tokens: { placeables: tokens } };
      game.combat = combat;
      load(wireCombatHud);
      hooks.updateCombat.at(-1)();
    }
    const combat = (started, combatants, currentTick = 5) => ({ started, currentTick, combatants: { find: (fn) => combatants.find(fn) } });

    it("shows rings when canvas not ready is a no-op", () => {
      const t = ringToken("t1");
      fire(combat(false, []), [t], false);
      expect(t.ring.visible).toBeNull();
    });
    it("visible when combat is not started, missing, or the token has no combatant", () => {
      const t = ringToken("t1");
      fire(combat(false, []), [t]);
      expect(t.ring.visible).toBe(true);
      const t2 = ringToken("t2");
      fire(null, [t2]);
      expect(t2.ring.visible).toBe(true);
      const t3 = ringToken("t3");
      fire(combat(true, [{ tokenId: "other" }]), [t3]);
      expect(t3.ring.visible).toBe(true);
    });
    it("visible only when at/behind the current tick and not yet acted", () => {
      const run = (c) => { const t = ringToken("t1"); fire(combat(true, [{ tokenId: "t1", ...c }]), [t]); return t.ring.visible; };
      expect(run({ initiative: 5, flags: {} })).toBe(true);
      expect(run({ initiative: 3, flags: { exalted2e: {} } })).toBe(true);
      expect(run({ initiative: 6, flags: {} })).toBe(false);
      expect(run({ initiative: 3, flags: { exalted2e: { actedThisTick: true } } })).toBe(false);
      expect(run({ flags: {} })).toBe(false);
    });
    it("tokens without a ring are ignored", () => {
      expect(() => fire(combat(true, []), [{ id: "x" }])).not.toThrow();
    });
    it("missing placeables is tolerated", () => {
      globalThis.canvas = { ready: true, tokens: undefined };
      load(wireCombatHud);
      expect(() => hooks.updateCombatant.at(-1)()).not.toThrow();
    });
  });

  describe("anima glow", () => {
    it("updateActor refreshes tokens whose tier/colour key changed", () => {
      load(wireCombatHud);
      const t1 = { _ex2eGlowCacheKey: "burning|a,b,c" };
      const t2 = { _ex2eGlowCacheKey: "burning|x" };
      const actor = { system: { anima: "burning" }, getFlag: () => ["a", "b", "c"], getActiveTokens: () => [t1, t2] };
      hooks.updateActor[0](actor);
      expect(glow).toHaveBeenCalledTimes(1);
      expect(glow).toHaveBeenCalledWith(t2);
      expect(t2._ex2eGlowCacheKey).toBeNull();
    });
    it("updateActor defaults to none and null colours", () => {
      load(wireCombatHud);
      const t = {};
      hooks.updateActor[0]({ system: {}, getFlag: undefined, getActiveTokens: () => [t] });
      expect(glow).toHaveBeenCalledWith(t);
      const cached = { _ex2eGlowCacheKey: "none|,," };
      glow.mockClear();
      hooks.updateActor[0]({ system: {}, getFlag: () => undefined, getActiveTokens: () => [cached] });
      expect(glow).not.toHaveBeenCalled();
    });
    it("refreshToken updates glow once per key and always re-applies ring visibility", () => {
      globalThis.canvas = { ready: true, tokens: { placeables: [] } };
      game.combat = null;
      load(wireCombatHud);
      const token = { actor: { system: { anima: "bonfire" }, getFlag: () => ["#f00", null, null] }, ring: { visible: false } };
      hooks.refreshToken[0](token);
      expect(glow).toHaveBeenCalledTimes(1);
      expect(token._ex2eGlowCacheKey).toBe("bonfire|#f00,,");
      expect(token.ring.visible).toBe(true);
      hooks.refreshToken[0](token);
      expect(glow).toHaveBeenCalledTimes(1);
    });
    it("refreshToken works for actor-less tokens", () => {
      game.combat = null;
      load(wireCombatHud);
      const token = { ring: { visible: false } };
      hooks.refreshToken[0](token);
      expect(glow).not.toHaveBeenCalled();
      expect(token.ring.visible).toBe(true);
    });
    it("refreshToken tolerates actors with no getFlag or anima", () => {
      game.combat = null;
      load(wireCombatHud);
      const token = { actor: { system: {} } };
      hooks.refreshToken[0](token);
      expect(token._ex2eGlowCacheKey).toBe("none|,,");
    });
  });
});
