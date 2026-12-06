import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { fakeEl } from "../_helpers/fake-dom.mjs";

const column = { appended: [], appendChild(el) { this.appended.push(el); } };
let canFlow = true;
vi.mock("../../module/ui/action-quickbar.mjs", () => ({ ensureCombatHUDLeftColumn: () => column }));
vi.mock("../../module/helpers/permissions.mjs", () => ({ ex2eCan: (k) => (k === "combatFlow" ? canFlow : false) }));

const { TickWheel } = await import("../../module/ui/tick-wheel.mjs");

/** Root stand-in: querySelector returns a stable fake element when the class is in innerHTML. */
function makeRoot() {
  const els = {};
  return {
    id: "", _html: "",
    classList: {
      _s: new Set(),
      add(...c) { c.forEach(x => this._s.add(x)); },
      remove(c) { this._s.delete(c); },
      toggle(c, f) { (f ?? !this._s.has(c)) ? this._s.add(c) : this._s.delete(c); },
      contains(c) { return this._s.has(c); },
    },
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = v; for (const k of Object.keys(els)) delete els[k]; },
    querySelector(sel) {
      const cls = sel.replace(".", "");
      if (!this._html.includes(`class="${cls}"`)) return null;
      return (els[sel] ??= fakeEl());
    },
  };
}

let root, prevDocument, prevCombat;
beforeEach(() => {
  root = makeRoot();
  prevDocument = globalThis.document;
  prevCombat = game.combat;
  globalThis.document = { createElement: () => root };
  column.appended.length = 0;
  canFlow = true;
  TickWheel._instance = null;
});
afterEach(() => {
  globalThis.document = prevDocument;
  game.combat = prevCombat;
});

const combatant = (name, initiative, pc = false) => ({ name, initiative, actor: { hasPlayerOwner: pc } });
const combat = (tick, combatants, extra = {}) => ({
  started: true, currentTick: tick,
  combatants: Object.assign([...combatants], { size: combatants.length }),
  advanceWheel: vi.fn().mockResolvedValue(undefined),
  endCombat: vi.fn().mockResolvedValue(undefined),
  ...extra,
});

describe("TickWheel construction", () => {
  it("builds a hidden root in the HUD left column", () => {
    const w = TickWheel.instance;
    expect(root.id).toBe("ex2e-tick-wheel");
    expect(root.classList.contains("hidden")).toBe(true);
    expect(root.classList.contains("ex2e-tick-wheel")).toBe(true);
    expect(column.appended).toEqual([root]);
    expect(TickWheel.instance).toBe(w);
  });
});

describe("TickWheel.refresh visibility", () => {
  it("hides when there is no started combat or no combatants", () => {
    const w = TickWheel.instance;
    root.classList.remove("hidden");
    game.combat = null;
    w.refresh();
    expect(root.classList.contains("hidden")).toBe(true);
    game.combat = { started: false, combatants: { size: 3 } };
    w.refresh();
    expect(root.classList.contains("hidden")).toBe(true);
    game.combat = { started: true, combatants: { size: 0 } };
    w.refresh();
    expect(root.classList.contains("hidden")).toBe(true);
  });

  it("renders expanded and shows the wheel for a started combat", () => {
    game.combat = combat(9, [combatant("A", 2)]);
    TickWheel.instance.refresh();
    expect(root.classList.contains("hidden")).toBe(false);
    expect(root.classList.contains("collapsed")).toBe(false);
    expect(root.innerHTML).toContain("tw-svg");
  });
});

describe("expanded view", () => {
  it("places combatants in initiative % 7 slots, escapes names, flags PCs vs NPCs", () => {
    game.combat = combat(3, [combatant("<b>Evil&Co</b>", 10), combatant("Hero", 17, true), combatant("NaN", NaN), combatant("Neg", -1)]);
    TickWheel.instance.refresh();
    const html = root.innerHTML;
    expect(html).toContain("&lt;b&gt;Evil&amp;Co&lt;/b&gt;");
    expect(html).toContain("tw-combatant-pc");
    expect(html).toContain("tw-combatant-npc");
    expect(html).toContain("tw-slot-current");
    expect(html).toContain('class="tw-slot-label tw-slot-label-current"');
    expect(html).toContain('<text x="100" y="96" class="tw-hub-label"');
    expect(html).toContain("EX2E.TickWheelCycleLabel:" + JSON.stringify({ cycle: 1, tick: 3 }));
  });

  it("cycle counter advances every seven ticks and negative ticks wrap", () => {
    game.combat = combat(15, [combatant("A", 0)]);
    TickWheel.instance.refresh();
    expect(root.innerHTML).toContain(JSON.stringify({ cycle: 3, tick: 1 }));
    game.combat = combat(-1, [combatant("A", 0)]);
    TickWheel.instance.refresh();
    expect(root.innerHTML).toContain('<text x="100" y="112" class="tw-hub-value" text-anchor="middle">6</text>');
  });

  it("caps dots at six per slot and shows +N overflow", () => {
    const many = Array.from({ length: 9 }, (_, i) => combatant(`C${i}`, 7));
    game.combat = combat(0, many);
    TickWheel.instance.refresh();
    expect((root.innerHTML.match(/tw-combatant /g) ?? []).length).toBe(6);
    expect(root.innerHTML).toContain(">+3</text>");
  });

  it("GM controls only when permitted; buttons call combat methods", async () => {
    const c = combat(0, [combatant("A", 0)]);
    game.combat = c;
    TickWheel.instance.refresh();
    expect(root.innerHTML).toContain("tw-next-tick");
    await root.querySelector(".tw-next-tick").listeners.click[0]();
    expect(c.advanceWheel).toHaveBeenCalledTimes(1);
    await root.querySelector(".tw-end-combat").listeners.click[0]();
    expect(c.endCombat).toHaveBeenCalledTimes(1);

    canFlow = false;
    TickWheel.instance.refresh();
    expect(root.innerHTML).not.toContain("tw-next-tick");
    expect(root.innerHTML).not.toContain("tw-end-combat");
  });
});

describe("collapse / expand toggle", () => {
  it("collapses then expands via the toggle pill", () => {
    game.combat = combat(8, [combatant("A", 0)]);
    const w = TickWheel.instance;
    w.refresh();
    root.querySelector(".tw-toggle").listeners.click[0]();
    expect(root.classList.contains("collapsed")).toBe(true);
    expect(root.innerHTML).toContain('<span class="tw-tick">1</span>');
    expect(root.innerHTML).toContain("EX2E.TickWheelExpand");
    root.querySelector(".tw-toggle").listeners.click[0]();
    expect(root.classList.contains("collapsed")).toBe(false);
    expect(root.innerHTML).toContain("tw-svg");
  });
});
