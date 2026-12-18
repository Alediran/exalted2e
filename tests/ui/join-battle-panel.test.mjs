import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { fakeEl } from "../_helpers/fake-dom.mjs";

const column = { firstChild: { id: "wheel" }, inserted: [], insertBefore(el, ref) { this.inserted.push([el, ref]); } };
let canFlow = true;
vi.mock("../../module/ui/action-quickbar.mjs", () => ({ ensureCombatHUDLeftColumn: () => column }));
vi.mock("../../module/helpers/permissions.mjs", () => ({ ex2eCan: (k) => (k === "combatFlow" ? canFlow : false) }));
const sceneCalls = [];
vi.mock("../../module/ui/social-scene.mjs", () => ({
  clearSocialScene: vi.fn(async () => { sceneCalls.push("clearSocialScene"); }),
  clearIntimacyAblation: vi.fn(async (a) => { sceneCalls.push(`ablation:${a.name}`); })
}));
vi.mock("../../module/combat/form-charms.mjs", () => ({ clearActorForms: vi.fn(async (a) => { sceneCalls.push(`forms:${a.name}`); }) }));
vi.mock("../../module/combat/anima-math.mjs", () => ({ stepDownAnima: vi.fn(async (a) => { sceneCalls.push(`anima:${a.name}`); }) }));

const { JoinBattlePanel } = await import("../../module/ui/join-battle-panel.mjs");

function makeRoot() {
  const els = {};
  return {
    id: "", _html: "",
    classList: {
      _s: new Set(),
      add(...c) { c.forEach(x => this._s.add(x)); },
      remove(c) { this._s.delete(c); },
      contains(c) { return this._s.has(c); },
    },
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = v; for (const k of Object.keys(els)) delete els[k]; },
    querySelectorAll() { return []; },
    querySelector(sel) {
      const cls = sel.replace(".", "");
      if (!new RegExp(`class="[^"]*\\b${cls}\\b[^"]*"`).test(this._html)) return null;
      return (els[sel] ??= fakeEl());
    },
  };
}

const owned = (own) => ({ testUserPermission: () => own });
const cbt = (id, successes, own = true) => ({ id, flags: { exalted2e: successes === undefined ? {} : { joinBattleSuccesses: successes } }, actor: owned(own) });
const mkCombat = (combatants, started = false) => ({
  started, scene: { id: "s1" }, combatants: { contents: combatants },
  rollInitiative: vi.fn().mockResolvedValue(undefined),
  rollJoinBattle: vi.fn().mockResolvedValue(undefined),
  rollJoinBattleForNPCs: vi.fn().mockResolvedValue(undefined),
  startCombat: vi.fn().mockResolvedValue(undefined),
});

let root, prev;
beforeEach(() => {
  root = makeRoot();
  prev = { document: globalThis.document, combat: game.combat, combats: game.combats, canvas: globalThis.canvas };
  globalThis.document = { createElement: () => root };
  game.combat = null; game.combats = { contents: [] };
  globalThis.canvas = { scene: { id: "s1", tokens: { contents: [] } } };
  column.inserted.length = 0;
  sceneCalls.length = 0;
  canFlow = true;
  JoinBattlePanel._instance = null;
});
afterEach(() => {
  globalThis.document = prev.document; game.combat = prev.combat; game.combats = prev.combats; globalThis.canvas = prev.canvas;
});

describe("JoinBattlePanel build", () => {
  it("inserts a hidden root before the first child of the column; instance is a singleton", () => {
    const p = JoinBattlePanel.instance;
    expect(root.id).toBe("ex2e-jb-panel");
    expect(root.classList.contains("hidden")).toBe(true);
    expect(column.inserted).toEqual([[root, column.firstChild]]);
    expect(JoinBattlePanel.instance).toBe(p);
  });
});

describe("refresh section selection", () => {
  it("GM with unrolled combatants sees Roll All / Roll NPCs plus End Scene", () => {
    game.combat = mkCombat([cbt("a", undefined), cbt("b", 3)]);
    JoinBattlePanel.instance.refresh();
    expect(root.classList.contains("hidden")).toBe(false);
    for (const c of ["jb-roll-all", "jb-roll-npcs", "jb-end-scene"]) expect(root.innerHTML).toContain(c);
    expect(root.innerHTML).not.toContain("jb-roll-mine");
    expect(root.innerHTML).not.toContain("jb-begin");
  });

  it("GM with everyone rolled sees Begin Encounter", () => {
    game.combat = mkCombat([cbt("a", 2), cbt("b", 3)]);
    JoinBattlePanel.instance.refresh();
    expect(root.innerHTML).toContain("jb-begin");
    expect(root.innerHTML).not.toContain("jb-roll-all");
  });

  it("player with owned unrolled combatants sees Roll Join Battle only; no End Scene", () => {
    canFlow = false;
    game.combat = mkCombat([cbt("a", undefined, true)]);
    JoinBattlePanel.instance.refresh();
    expect(root.innerHTML).toContain("jb-roll-mine");
    expect(root.innerHTML).not.toContain("jb-end-scene");
  });

  it("player with nothing to roll hides the panel; player with all rolled hides too", () => {
    canFlow = false;
    game.combat = mkCombat([cbt("a", undefined, false)]);
    const p = JoinBattlePanel.instance;
    p.refresh();
    expect(root.classList.contains("hidden")).toBe(true);
    game.combat = mkCombat([cbt("a", 1, true)]);
    p.refresh();
    expect(root.classList.contains("hidden")).toBe(true);
  });

  it("a started combat hides End Scene while the Battle Wheel is on; an empty combat keeps it", () => {
    game.combat = mkCombat([cbt("a", undefined)], true);
    JoinBattlePanel.instance.refresh();
    expect(root.innerHTML).not.toContain("jb-end-scene");
    expect(root.innerHTML).not.toContain("jb-title");
    game.combat = mkCombat([]);
    JoinBattlePanel.instance.refresh();
    expect(root.innerHTML).not.toContain("jb-roll");
    expect(root.innerHTML).toContain("jb-type");   // type picker shows before any roll
  });

  it("no combat: GM gets End Scene, non-GM hides", () => {
    const p = JoinBattlePanel.instance;
    p.refresh();
    expect(root.innerHTML).toContain("jb-end-scene");
    canFlow = false;
    p.refresh();
    expect(root.classList.contains("hidden")).toBe(true);
  });

  it("falls back to the combat of the current scene when game.combat is unset", () => {
    game.combats = { contents: [{ ...mkCombat([cbt("a", undefined)]), scene: { id: "other" } }, mkCombat([cbt("a", undefined)])] };
    JoinBattlePanel.instance.refresh();
    expect(root.innerHTML).toContain("jb-roll-all");
  });

  it("accepts an iterable combatants collection without .contents", () => {
    const c = mkCombat([]);
    c.combatants = [cbt("a", undefined)];
    game.combat = c;
    JoinBattlePanel.instance.refresh();
    expect(root.innerHTML).toContain("jb-roll-all");
  });
});

describe("click handlers", () => {
  it("Roll All / Roll NPCs / Begin delegate to the combat", async () => {
    const c = mkCombat([cbt("a", undefined)]);
    game.combat = c;
    JoinBattlePanel.instance.refresh();
    await root.querySelector(".jb-roll-all").listeners.click[0]();
    await root.querySelector(".jb-roll-npcs").listeners.click[0]();
    expect(c.rollJoinBattle).toHaveBeenCalledTimes(1);
    expect(c.rollJoinBattleForNPCs).toHaveBeenCalledTimes(1);

    const c2 = mkCombat([cbt("a", 1)]);
    game.combat = c2;
    JoinBattlePanel.instance.refresh();
    await root.querySelector(".jb-begin").listeners.click[0]();
    expect(c2.startCombat).toHaveBeenCalledTimes(1);
  });

  it("Roll mine rolls only the user's own unrolled combatants, and skips when none", async () => {
    canFlow = false;
    const c = mkCombat([cbt("mine", undefined, true), cbt("theirs", undefined, false), cbt("done", 2, true)]);
    game.combat = c;
    JoinBattlePanel.instance.refresh();
    await root.querySelector(".jb-roll-mine").listeners.click[0]();
    expect(c.rollInitiative).toHaveBeenCalledWith(["mine"]);

    c.rollInitiative.mockClear();
    c.combatants.contents = [cbt("done", 2, true)];
    await root.querySelector(".jb-roll-mine").listeners.click[0]();
    expect(c.rollInitiative).not.toHaveBeenCalled();
  });

  it("End Scene clears social scene and steps every scene actor", async () => {
    canvas.scene.tokens.contents = [{ actor: { name: "A" } }, { actor: null }, { actor: { name: "B" } }];
    JoinBattlePanel.instance.refresh();
    await root.querySelector(".jb-end-scene").listeners.click[0]();
    expect(sceneCalls).toEqual([
      "clearSocialScene",
      "forms:A", "ablation:A", "anima:A",
      "forms:B", "ablation:B", "anima:B"
    ]);
  });

  it("End Scene handles a scene without tokens", async () => {
    canvas.scene = null;
    JoinBattlePanel.instance.refresh();
    await root.querySelector(".jb-end-scene").listeners.click[0]();
    expect(sceneCalls).toEqual(["clearSocialScene"]);
  });
});
