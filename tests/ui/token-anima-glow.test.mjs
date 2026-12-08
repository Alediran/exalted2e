import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

let palette = [];
vi.mock("../../module/config.mjs", () => ({ getAnimaPalette: () => palette }));

const { refreshTokenAnimaGlow } = await import("../../module/ui/token-anima-glow.mjs");

const flush = () => new Promise(r => setTimeout(r, 0));

function makeActor({ type = "character", anima = "burning", flags = {} } = {}) {
  return { type, system: { anima }, getFlag: (_s, k) => flags[k] };
}
function makeToken(actor, extra = {}) {
  const added = [];
  return {
    actor, w: 100, h: 100, mesh: {},
    document: { updateSource: vi.fn(), getFlag: vi.fn().mockReturnValue([]), canUserModify: vi.fn().mockReturnValue(true) },
    addChildAt: vi.fn((c) => added.push(c)),
    added,
    ...extra
  };
}

let tickers, prevPIXI, prevTM, prevGame;
beforeEach(() => {
  tickers = [];
  palette = [];
  prevPIXI = globalThis.PIXI; prevTM = globalThis.TokenMagic; prevGame = game.modules;
  game.modules = { get: () => null };
  class Container { constructor() { this.children = []; this.alpha = 1; } addChild(c) { this.children.push(c); } destroy = vi.fn(); }
  class Graphics { beginFill() {} drawCircle(x, y, r) { this.r = r; } endFill() {} }
  class BlurFilter {}
  class Color { constructor(h) { this.h = h; } toNumber() { return 0xff0000; } }
  globalThis.PIXI = {
    Container, Graphics, BlurFilter, Color, BLEND_MODES: { ADD: 1 },
    Ticker: { shared: { add: vi.fn(f => tickers.push(f)), remove: vi.fn() } }
  };
  globalThis.TokenMagic = undefined;
});
afterEach(() => {
  globalThis.PIXI = prevPIXI; globalThis.TokenMagic = prevTM; game.modules = prevGame;
});

describe("refreshTokenAnimaGlow guards", () => {
  it("ignores tokens without a character actor", () => {
    const t = makeToken(null);
    refreshTokenAnimaGlow(t);
    refreshTokenAnimaGlow(makeToken(makeActor({ type: "npc" })));
    expect(t.addChildAt).not.toHaveBeenCalled();
    expect(t.document.updateSource).not.toHaveBeenCalled();
  });
});

describe("PIXI glow path", () => {
  it("draws one ring per colour with growing radius, adds container at index 0, default effect none for burning", () => {
    const t = makeToken(makeActor({ anima: "burning", flags: { animaColors: ["#f00", null, "#00f"] } }));
    refreshTokenAnimaGlow(t);
    const c = t.added[0];
    expect(t.addChildAt).toHaveBeenCalledWith(c, 0);
    expect(c.alpha).toBe(0.55);
    expect(c.children.map(g => g.r)).toEqual([58, 66]);
    expect(PIXI.Ticker.shared.add).not.toHaveBeenCalled();
    expect(t._ex2eGlowContainer).toBe(c);
  });

  it("bonfire defaults to a pulse tick that oscillates around the tier alpha", () => {
    const t = makeToken(makeActor({ anima: "bonfire", flags: { animaColors: ["#f00", null, null] } }));
    refreshTokenAnimaGlow(t);
    const c = t.added[0];
    expect(tickers).toHaveLength(1);
    expect(c._glowTick).toBe(tickers[0]);
    tickers[0]();
    expect(Math.abs(c.alpha - 0.75)).toBeLessThanOrEqual(0.18 + 1e-9);
  });

  it("flicker effect keeps alpha within clamp bounds", () => {
    const t = makeToken(makeActor({ anima: "totemic", flags: { animaColors: ["#fff", null, null], animaEffects: { totemic: "flicker" } } }));
    refreshTokenAnimaGlow(t);
    const c = t.added[0];
    for (let i = 0; i < 20; i++) tickers[0]();
    expect(c.alpha).toBeGreaterThanOrEqual(0.05);
    expect(c.alpha).toBeLessThanOrEqual(1);
  });

  it("falls back to the exalt palette when no colours are set, and bails when palette is empty", () => {
    palette = [{ hex: "#abcdef" }];
    const t = makeToken(makeActor({ anima: "glowing" }));
    refreshTokenAnimaGlow(t);
    expect(t.added[0].children).toHaveLength(1);
    palette = [];
    const t2 = makeToken(makeActor({ anima: "glowing" }));
    refreshTokenAnimaGlow(t2);
    expect(t2.addChildAt).not.toHaveBeenCalled();
  });

  it("removes a previous container and its ticker before redrawing; none/dim clear only", () => {
    const old = { _glowTick: () => {}, destroy: vi.fn() };
    const t = makeToken(makeActor({ anima: "none" }), { _ex2eGlowContainer: old });
    refreshTokenAnimaGlow(t);
    expect(PIXI.Ticker.shared.remove).toHaveBeenCalledWith(old._glowTick);
    expect(old.destroy).toHaveBeenCalledWith({ children: true });
    expect(t._ex2eGlowContainer).toBeNull();
    const old2 = { destroy: vi.fn() };
    const t2 = makeToken(makeActor({ anima: "dim" }), { _ex2eGlowContainer: old2 });
    refreshTokenAnimaGlow(t2);
    expect(old2.destroy).toHaveBeenCalled();
    expect(t2.addChildAt).not.toHaveBeenCalled();
  });

  it("skips drawing when the token has no mesh", () => {
    const t = makeToken(makeActor({ anima: "burning", flags: { animaColors: ["#f00", null, null] } }), { mesh: null });
    refreshTokenAnimaGlow(t);
    expect(t.addChildAt).not.toHaveBeenCalled();
  });

  it("uses PIXI.filters.BlurFilter when PIXI.BlurFilter is absent", () => {
    const B = class {};
    PIXI.filters = { BlurFilter: B }; PIXI.BlurFilter = undefined;
    const t = makeToken(makeActor({ anima: "burning", flags: { animaColors: ["#f00", null, null] } }));
    refreshTokenAnimaGlow(t);
    expect(t.added[0].children[0].filters[0]).toBeInstanceOf(B);
  });
});

describe("token light", () => {
  it("applies tier light config with outermost colour and animation type", () => {
    const t = makeToken(makeActor({ anima: "totemic", flags: { animaColors: ["#111", "#222", null], animaLightEffects: { totemic: "torch" } } }));
    refreshTokenAnimaGlow(t);
    expect(t.document.updateSource).toHaveBeenCalledWith({
      light: { bright: 0.3, dim: 0.3, alpha: 0.6, color: "#222", animation: { type: "torch", speed: 4 } }
    });
  });
  it("burning defaults to no animation and gold when no colours", () => {
    palette = [];
    const t = makeToken(makeActor({ anima: "burning" }));
    refreshTokenAnimaGlow(t);
    expect(t.document.updateSource.mock.calls[0][0].light).toMatchObject({ color: "#FFD700", animation: { type: null, speed: 0 } });
  });
  it("tiers without light config clear the light", () => {
    const t = makeToken(makeActor({ anima: "glowing", flags: { animaColors: ["#111", null, null] } }));
    refreshTokenAnimaGlow(t);
    expect(t.document.updateSource).toHaveBeenCalledWith({ light: { bright: 0, dim: 0, alpha: 0, animation: { type: null } } });
  });
});

describe("TokenMagic path", () => {
  function tmfx({ stored = [], presets = {} } = {}) {
    game.modules = { get: () => ({ active: true }) };
    globalThis.TokenMagic = {
      deleteFilters: vi.fn().mockResolvedValue(undefined),
      addFilters: vi.fn().mockResolvedValue(undefined),
      getPreset: vi.fn((n) => presets[n])
    };
    const t = makeToken(null);
    t.document.getFlag = vi.fn().mockReturnValue(stored);
    return t;
  }
  const withActor = (t, actor) => { t.actor = actor; return t; };

  it("deletes only exalted2e anima filters (unique ids) and stops for none/dim", async () => {
    const t = withActor(tmfx({ stored: [
      { tmFilters: { tmFilterId: "exalted2e-anima-0" } },
      { tmFilters: { tmFilterId: "exalted2e-anima-0" } },
      { tmFilters: { tmFilterId: "other" } },
      {}
    ] }), makeActor({ anima: "none" }));
    refreshTokenAnimaGlow(t);
    await flush();
    expect(TokenMagic.deleteFilters).toHaveBeenCalledTimes(1);
    expect(TokenMagic.deleteFilters).toHaveBeenCalledWith(t, "exalted2e-anima-0");
    expect(TokenMagic.addFilters).not.toHaveBeenCalled();
  });

  it("does not write token flags when the user cannot update the token", async () => {
    const t = withActor(tmfx({ stored: [{ tmFilters: { tmFilterId: "exalted2e-anima-0" } }] }), makeActor({ anima: "none" }));
    t.document.canUserModify.mockReturnValue(false);
    refreshTokenAnimaGlow(t);
    await flush();
    expect(TokenMagic.deleteFilters).not.toHaveBeenCalled();
    expect(TokenMagic.addFilters).not.toHaveBeenCalled();
  });

  it("tolerates a missing stored-filters flag", async () => {
    const t = withActor(tmfx(), makeActor({ anima: "dim" }));
    t.document.getFlag = vi.fn().mockReturnValue(undefined);
    refreshTokenAnimaGlow(t);
    await flush();
    expect(TokenMagic.deleteFilters).not.toHaveBeenCalled();
  });

  it("custom params win over presets and get sequential filter ids", async () => {
    const t = withActor(tmfx(), makeActor({ anima: "bonfire", flags: { animaTmfxCustomParams: { bonfire: [{ filterType: "glow" }, { filterType: "bloom" }] }, animaTmfxPresets: { bonfire: "x" } } }));
    refreshTokenAnimaGlow(t);
    await flush();
    expect(TokenMagic.addFilters.mock.calls.map(c => c[1][0].filterId)).toEqual(["exalted2e-anima-0", "exalted2e-anima-1"]);
    expect(TokenMagic.getPreset).not.toHaveBeenCalled();
  });

  it("preset strengths are scaled by tier; padding rounds; unrelated fields untouched", async () => {
    const t = withActor(tmfx({ presets: { fire: [{ filterType: "glow", outerStrength: 2, innerStrength: 1, auraIntensity: 3, subAuraIntensity: 4, padding: 10, other: "k" }] } }),
      makeActor({ anima: "totemic", flags: { animaTmfxPresets: { totemic: "fire" } } }));
    refreshTokenAnimaGlow(t);
    await flush();
    const p = TokenMagic.addFilters.mock.calls[0][1][0];
    expect(p).toMatchObject({ outerStrength: 2.6, innerStrength: 1.3, other: "k", padding: 13, filterId: "exalted2e-anima-0" });
    expect(p.auraIntensity).toBeCloseTo(3.9);
    expect(p.subAuraIntensity).toBeCloseTo(5.2);
  });

  it("no preset, 'none' preset or unknown preset adds nothing", async () => {
    for (const flags of [{}, { animaTmfxPresets: { burning: "none" } }, { animaTmfxPresets: { burning: "ghost" } }]) {
      const t = withActor(tmfx(), makeActor({ anima: "burning", flags }));
      refreshTokenAnimaGlow(t);
      await flush();
      expect(TokenMagic.addFilters).not.toHaveBeenCalled();
    }
  });

  it("errors in the TMFX update are logged, not thrown", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const t = withActor(tmfx(), makeActor({ anima: "none" }));
    t.document.getFlag = vi.fn(() => { throw new Error("boom"); });
    expect(() => refreshTokenAnimaGlow(t)).not.toThrow();
    await flush();
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});
