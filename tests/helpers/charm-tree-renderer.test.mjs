import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { renderTree, drawConnectors } from "../../module/helpers/charm-tree-renderer.mjs";
import { CARD_WIDTH, ROW_HEIGHT } from "../../module/helpers/charm-tree-layout.mjs";

// Minimal DOM stand-in (vitest runs in the node environment).
class FakeEl {
  constructor(tag) {
    this.tagName = tag;
    this.children = [];
    this.style = {};
    this.dataset = {};
    this.attrs = {};
    this.className = "";
    this.textContent = "";
    this._rect = null;
  }
  get firstChild() { return this.children[0] ?? null; }
  appendChild(c) { this.children.push(c); return c; }
  removeChild(c) { this.children.splice(this.children.indexOf(c), 1); return c; }
  setAttribute(k, v) { this.attrs[k] = v; }
  set innerHTML(_) { this.children = []; }
  getBoundingClientRect() { return this._rect; }
}

const rect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });

let origDocument;
beforeEach(() => {
  origDocument = globalThis.document;
  globalThis.document = {
    createElement: tag => new FakeEl(tag),
    createElementNS: (_ns, tag) => new FakeEl(tag),
  };
});
afterEach(() => { globalThis.document = origDocument; });

const charmNode = (id, tier, extra = {}, sys = {}) => ({
  id, tier, isVirtual: false,
  charm: { id: `c-${id}`, name: `Charm ${id}`, system: { charmUid: id, essence: 2, minAbility: 3, ...sys } },
  ...extra,
});

function tree(nodes, edges = []) {
  const tierMap = new Map();
  let maxTier = 0;
  for (const n of nodes) {
    if (!tierMap.has(n.tier)) tierMap.set(n.tier, []);
    tierMap.get(n.tier).push(n);
    maxTier = Math.max(maxTier, n.tier);
  }
  return { nodes: new Map(nodes.map(n => [n.id, n])), edges, tierMap, maxTier };
}

const countText = (s, ch) => [...s].filter(c => c === ch).length;

describe("renderTree", () => {
  it("builds a sized canvas with one absolutely positioned element per node", () => {
    const container = new FakeEl("div");
    container.children.push(new FakeEl("stale"));
    const t = tree([charmNode("a", 0), charmNode("b", 1)]);
    const { nodeEls, canvas } = renderTree(container, t, "solar", { solar: "#f00" }, { solar: "#fee" });

    expect(container.children).toEqual([canvas]);
    expect(canvas.className).toBe("charm-tree-canvas");
    expect(nodeEls.size).toBe(2);
    expect(canvas.children).toHaveLength(2);
    expect(canvas.style.height).toBe(`${2 * ROW_HEIGHT}px`);
    const maxLeft = Math.max(...[...nodeEls.values()].map(e => parseInt(e.style.left, 10)));
    expect(canvas.style.width).toBe(`${maxLeft + CARD_WIDTH}px`);

    const a = nodeEls.get("a");
    const b = nodeEls.get("b");
    expect(a.dataset.nodeId).toBe("a");
    expect(a.style.position).toBe("absolute");
    expect(a.style.top).toBe(`${ROW_HEIGHT / 2}px`);
    expect(b.style.top).toBe(`${ROW_HEIGHT + ROW_HEIGHT / 2}px`);
    expect(a.style.transform).toBe("translateY(-50%)");
  });

  it("dispatches ghost, virtual, and charm nodes to the right builders", () => {
    const ghost = { id: "g", tier: 0, isGhost: true, charm: null, virtualLabel: "↱ Other", ghostName: "Other", ghostAbility: "melee" };
    const virt = { id: "v", tier: 0, isVirtual: true, charm: null, virtualLabel: "(Any Melee Excellency)" };
    const t = tree([ghost, virt, charmNode("c", 1)]);
    const { nodeEls } = renderTree(new FakeEl("div"), t, "solar", {}, {});

    const g = nodeEls.get("g");
    expect(g.className).toBe("charm-tree-card charm-tree-card--ghost");
    expect(g.title).toBe("Other (melee tree — cross-tree prerequisite)");
    expect(g.children[0]).toMatchObject({ className: "charm-tree-card__ghost-label", textContent: "↱ Other" });

    const v = nodeEls.get("v");
    expect(v.className).toBe("charm-tree-virtual-node charm-tree-virtual-node--neutral");
    expect(v.textContent).toBe("(Any Melee Excellency)");

    expect(nodeEls.get("c").className).toBe("charm-tree-card charm-tree-card--neutral");
  });

  it("handles an empty tier and missing color maps (defaults)", () => {
    const t = { nodes: new Map(), edges: [], tierMap: new Map([[0, [charmNode("a", 0)]]]), maxTier: 2 };
    const { nodeEls, canvas } = renderTree(new FakeEl("div"), t, "lunar");
    expect(nodeEls.size).toBe(1);
    expect(canvas.style.height).toBe(`${3 * ROW_HEIGHT}px`);
    const pips = nodeEls.get("a").children[0];
    expect(pips.style.color).toBe("#888");
  });

  it("virtual node in the owned state takes the splat colours; fallbacks apply when absent", () => {
    const owned = { id: "v", tier: 0, isVirtual: true, charm: null, cardState: "owned", virtualLabel: "L" };
    const { nodeEls } = renderTree(new FakeEl("div"), tree([owned]), "solar", { solar: "#f00" }, { solar: "#fee" });
    const v = nodeEls.get("v");
    expect(v.className).toContain("--owned");
    expect(v.style).toMatchObject({ borderColor: "#f00", color: "#f00", backgroundColor: "#fee" });

    const { nodeEls: n2 } = renderTree(new FakeEl("div"), tree([{ ...owned, virtualLabel: undefined }]), "solar", {}, {});
    expect(n2.get("v").textContent).toBe("");
    expect(n2.get("v").style.borderColor).toBe("#888");
  });

  it("ghost node without a virtualLabel renders an empty label", () => {
    const ghost = { id: "g", tier: 0, isGhost: true, charm: null, ghostName: "X", ghostAbility: "y" };
    const { nodeEls } = renderTree(new FakeEl("div"), tree([ghost]), "solar", {}, {});
    expect(nodeEls.get("g").children[0].textContent).toBe("");
  });
});

describe("charm card rendering", () => {
  beforeEach(() => { globalThis.game = { i18n: { localize: k => k } }; });
  const render = (node, exalt = "solar") =>
    renderTree(new FakeEl("div"), tree([node]), exalt, { [exalt]: "#f00" }, { [exalt]: "#fee" }).nodeEls.get(node.id);

  it("neutral card: essence pips, name, ability pips, no button/borders", () => {
    const el = render(charmNode("a", 0));
    expect(el.dataset).toMatchObject({ charmId: "c-a", charmUid: "a", nodeId: "a" });
    const [ess, name, abil] = el.children;
    expect(el.children).toHaveLength(3);
    expect(ess.className).toBe("charm-tree-card__pips charm-tree-card__pips--essence");
    expect(ess.textContent).toBe("●●○○○○○○○○");
    expect(name.textContent).toBe("Charm a");
    expect(name.style.color).toBeUndefined();
    expect(abil.className).toContain("pips--ability");
    expect(abil.textContent).toBe("●●●○○○○○○○");
    expect(abil.style.color).toBe("#c66");
    expect(el.style.borderColor).toBeUndefined();
  });

  it("essence and ability pips are clamped to 10; defaults when unset", () => {
    const big = render(charmNode("a", 0, {}, { essence: 15, minAbility: 20 }));
    expect(countText(big.children[0].textContent, "●")).toBe(10);
    expect(countText(big.children[2].textContent, "●")).toBe(10);
    const bare = render({ id: "z", tier: 0, charm: { id: "cz", name: "Z", system: {} } });
    expect(countText(bare.children[0].textContent, "●")).toBe(1);
    expect(countText(bare.children[2].textContent, "●")).toBe(0);
    expect(bare.dataset.charmUid).toBe("");
  });

  it("infernal cards have no ability pip row", () => {
    const el = render(charmNode("a", 0), "infernal");
    expect(el.children).toHaveLength(2);
  });

  it("owned: black border/name, splat background, no learn button", () => {
    const el = render(charmNode("a", 0, { cardState: "owned" }));
    expect(el.className).toContain("--owned");
    expect(el.style.borderColor).toBe("#000");
    expect(el.style.backgroundColor).toBe("#fee");
    expect(el.children[1].style.color).toBe("#000");
    expect(el.children.some(c => c.tagName === "button")).toBe(false);
  });

  it("locked: grey name, no border or button", () => {
    const el = render(charmNode("a", 0, { cardState: "locked" }));
    expect(el.children[1].style.color).toBe("#888");
    expect(el.style.borderColor).toBeUndefined();
    expect(el.children.some(c => c.tagName === "button")).toBe(false);
  });

  it.each(["purchasable", "available"])("%s: splat border/name and a Learn button", (state) => {
    const el = render(charmNode("a", 0, { cardState: state }));
    expect(el.style.borderColor).toBe("#f00");
    expect(el.children[1].style.color).toBe("#f00");
    const btn = el.children.at(-1);
    expect(btn.tagName).toBe("button");
    expect(btn.type).toBe("button");
    expect(btn.dataset.action).toBe("learnCharm");
    expect(btn.className).toBe("charm-tree-card__learn-btn");
    expect(btn.textContent).toBe("EX2E.CharmTree.Learn");
    expect(btn.style).toMatchObject({ borderColor: "#f00", color: "#f00" });
  });

  it("multi-purchase charm shows a pip track and 'Learn Again' once purchased", () => {
    const fresh = render(charmNode("a", 0, { cardState: "purchasable", pipData: { current: 0, max: 3 } }));
    const track = fresh.children.find(c => c.className === "charm-tree-card__purchase-pips");
    expect(track.textContent).toBe("○○○");
    expect(track.style.color).toBe("#f00");
    expect(fresh.children.at(-1).textContent).toBe("EX2E.CharmTree.Learn");

    const again = render(charmNode("b", 0, { cardState: "available", pipData: { current: 2, max: 3 } }));
    expect(again.children.find(c => c.className === "charm-tree-card__purchase-pips").textContent).toBe("●●○");
    expect(again.children.at(-1).textContent).toBe("EX2E.CharmTree.LearnAgain");
  });
});

describe("drawConnectors", () => {
  const container = (over = {}) => {
    const c = new FakeEl("div");
    c.scrollWidth = 500; c.scrollHeight = 400; c.scrollLeft = 10; c.scrollTop = 20;
    c._rect = rect(100, 50, 500, 400);
    return Object.assign(c, over);
  };
  const nodeAt = (r) => { const e = new FakeEl("div"); e._rect = r; return e; };

  it("clears previous children, sizes the svg, and draws vertical edges centre-bottom to centre-top", () => {
    const svg = new FakeEl("svg");
    svg.children.push(new FakeEl("old"), new FakeEl("old2"));
    const nodeEls = new Map([["a", nodeAt(rect(100, 50, 100, 40))], ["b", nodeAt(rect(200, 250, 100, 40))]]);
    drawConnectors(svg, container(), [{ fromId: "a", toId: "b", skip: false }], nodeEls);

    expect(svg.attrs).toMatchObject({ width: "500", height: "400" });
    expect(svg.children).toHaveLength(1);
    const line = svg.children[0];
    expect(line.tagName).toBe("line");
    // x1 = 100+50-100+10 = 60; y1 = 90-50+20 = 60; x2 = 200+50-100+10 = 160; y2 = 250-50+20 = 220
    expect(line.attrs).toMatchObject({ x1: "60", y1: "60", x2: "160", y2: "220", stroke: "#777", "stroke-width": "1.5" });
    expect(line.attrs["stroke-dasharray"]).toBeUndefined();
  });

  it("skip edges are dashed and orange", () => {
    const svg = new FakeEl("svg");
    const nodeEls = new Map([["a", nodeAt(rect(0, 0, 10, 10))], ["b", nodeAt(rect(0, 100, 10, 10))]]);
    drawConnectors(svg, container(), [{ fromId: "a", toId: "b", skip: true }], nodeEls);
    expect(svg.children[0].attrs).toMatchObject({ stroke: "#c84", "stroke-dasharray": "5,3" });
  });

  it("same-tier edges anchor on facing sides at vertical centre, left-to-right and right-to-left", () => {
    const svg = new FakeEl("svg");
    const nodeEls = new Map([["l", nodeAt(rect(100, 50, 100, 40))], ["r", nodeAt(rect(300, 50, 100, 40))]]);
    drawConnectors(svg, container(), [
      { fromId: "l", toId: "r", sameTier: true },
      { fromId: "r", toId: "l", sameTier: true },
    ], nodeEls);
    const [lr, rl] = svg.children;
    // l->r: x1 = right of l (200)-100+10 = 110; x2 = left of r (300)-100+10 = 210; y = 70-50+20 = 40
    expect(lr.attrs).toMatchObject({ x1: "110", x2: "210", y1: "40", y2: "40" });
    // r->l: x1 = left of r = 210; x2 = right of l = 110
    expect(rl.attrs).toMatchObject({ x1: "210", x2: "110", y1: "40", y2: "40" });
  });

  it("skips edges whose endpoints are missing", () => {
    const svg = new FakeEl("svg");
    const nodeEls = new Map([["a", nodeAt(rect(0, 0, 10, 10))]]);
    drawConnectors(svg, container(), [{ fromId: "a", toId: "ghost" }, { fromId: "x", toId: "a" }], nodeEls);
    expect(svg.children).toHaveLength(0);
  });

  it("adds a ×N label at the edge midpoint only when minPurchases > 1", () => {
    const svg = new FakeEl("svg");
    const nodeEls = new Map([["a", nodeAt(rect(100, 50, 100, 40))], ["b", nodeAt(rect(200, 250, 100, 40))]]);
    drawConnectors(svg, container(), [
      { fromId: "a", toId: "b", minPurchases: 3 },
      { fromId: "a", toId: "b", minPurchases: 1 },
      { fromId: "a", toId: "b" },
    ], nodeEls);
    const texts = svg.children.filter(c => c.tagName === "text");
    expect(svg.children.filter(c => c.tagName === "line")).toHaveLength(3);
    expect(texts).toHaveLength(1);
    expect(texts[0].textContent).toBe("×3");
    // mid = (110, 140) -> x+3, y-3
    expect(texts[0].attrs).toMatchObject({ x: "113", y: "137", fill: "#c48" });
  });
});
