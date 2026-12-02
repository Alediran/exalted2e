import { vi, describe, it, expect, beforeEach, afterEach, beforeAll, afterAll } from "vitest";
import { AnimaColorDialog } from "../../module/dialogs/anima-color-dialog.mjs";
import { fakeEl } from "../_helpers/fake-dom.mjs";

const A = AnimaColorDialog.DEFAULT_OPTIONS.actions;

// ── base-class shims the real AppV2 provides ────────────────────────────
const proto = foundry.applications.api.ApplicationV2.prototype;
beforeAll(() => {
  proto._attachPartListeners = vi.fn();
  proto._onClose = vi.fn().mockResolvedValue();
});
afterAll(() => { delete proto._attachPartListeners; delete proto._onClose; });

function makeActor(flags = {}, over = {}) {
  return {
    id: "act1",
    system: { exaltType: "solar", caste: "dawn" },
    getFlag: vi.fn((scope, key) => flags[key]),
    setFlag: vi.fn().mockResolvedValue(),
    ...over,
  };
}

function make(flags = {}, { tmfx = false, actor } = {}) {
  game.modules = { get: () => (tmfx ? { active: true } : undefined) };
  const a = actor ?? makeActor(flags);
  const d = new AnimaColorDialog({ actor: a });
  d.render = vi.fn(); d.close = vi.fn();
  return { d, actor: a };
}

function makeToken(filters = []) {
  const state = { filters };
  return {
    state,
    actor: { id: "act1" },
    document: { getFlag: vi.fn((scope, key) => (scope === "tokenmagic" && key === "filters" ? state.filters : undefined)) },
  };
}

const f = (id, params, internal) => ({ tmFilters: { tmFilterId: id, tmFilterInternalId: internal, tmParams: params } });

let hooks;
beforeEach(() => {
  hooks = [];
  Hooks.on = vi.fn((name, fn) => { hooks.push({ name, fn }); return hooks.length; });
  Hooks.off = vi.fn();
  globalThis.canvas = { tokens: { placeables: [] } };
  globalThis.CONFIG = { Canvas: { lightAnimations: { torch: { label: "Torch" } } } };
  globalThis.TokenMagic = {
    deleteFilters: vi.fn().mockResolvedValue(),
    addFilters: vi.fn().mockResolvedValue(),
    getPresets: vi.fn(() => [{ name: "Zap" }, { name: "Aura" }]),
    getPreset: vi.fn(() => [{ outerStrength: 2, padding: 10 }]),
    filterEditor: vi.fn(),
  };
});
afterEach(() => {
  delete globalThis.TokenMagic; delete globalThis.canvas; delete globalThis.CONFIG; delete game.modules;
});

describe("AnimaColorDialog constructor", () => {
  it("defaults slots, effects and presets", () => {
    const { d } = make();
    expect(d._slots).toEqual([null, null, null]);
    expect(d._effects).toEqual({ burning: "none", bonfire: "pulse", totemic: "pulse" });
    expect(d._lights).toEqual({ burning: "none", bonfire: "pulse", totemic: "pulse" });
    expect(d._tmfxActive).toBe(false);
    expect(d._tmfxPresets).toEqual({ burning: "none", bonfire: "none", totemic: "none" });
    expect(d._tmfxCustomParams).toEqual({ burning: null, bonfire: null, totemic: null });
  });
  it("merges stored flags over the defaults", () => {
    const { d } = make({
      animaColors: ["#fff", null, null], animaEffects: { burning: "flicker" },
      animaLightEffects: { totemic: "torch" }, animaTmfxPresets: { bonfire: "Zap" },
      animaTmfxCustomParams: { totemic: [{ a: 1 }] },
    }, { tmfx: true });
    expect(d._slots[0]).toBe("#fff");
    expect(d._effects.burning).toBe("flicker");
    expect(d._lights.totemic).toBe("torch");
    expect(d._tmfxPresets.bonfire).toBe("Zap");
    expect(d._tmfxCustomParams.totemic).toEqual([{ a: 1 }]);
    expect(d._tmfxActive).toBe(true);
  });
});

describe("AnimaColorDialog._prepareContext", () => {
  it("builds palette entries with slot indices and tier rows without TokenMagic", async () => {
    const { d } = make({ animaColors: [null, null, null] });
    const palette = (await d._prepareContext({})).palette;
    const ctx = await d._prepareContext({});
    expect(ctx.tmfxActive).toBe(false);
    expect(ctx.tmfxOptions).toBeNull();
    expect(ctx.effectTiers.map(t => t.tier)).toEqual(["burning", "bonfire", "totemic"]);
    expect(ctx.effectTiers[1]).toMatchObject({ currentGlow: "pulse", currentLight: "pulse", currentTmfx: "none", hasCustomParams: false });
    expect(ctx.glowOptions.map(o => o.value)).toEqual(["none", "pulse", "flicker"]);
    expect(ctx.lightOptions).toEqual([{ value: "none", label: "EX2E.AnimaEffectNone" }, { value: "torch", label: "Torch" }]);
    expect(palette.length).toBeGreaterThan(0);
    expect(palette.every(p => p.slotIndex === -1)).toBe(true);
    expect(ctx.hasToken).toBe(false);
  });

  it("marks assigned palette colours with their slot", async () => {
    const probe = make();
    const hex = (await probe.d._prepareContext({})).palette[0].hex;
    const { d } = make({ animaColors: [null, hex, null] });
    const ctx = await d._prepareContext({});
    expect(ctx.palette[0].slotIndex).toBe(1);
  });

  it("lists TokenMagic presets alphabetically and flags custom params", async () => {
    const { d } = make({ animaTmfxCustomParams: { burning: [{ x: 1 }] } }, { tmfx: true });
    const ctx = await d._prepareContext({});
    expect(ctx.tmfxOptions.map(o => o.value)).toEqual(["none", "Aura", "Zap"]);
    expect(ctx.effectTiers[0].hasCustomParams).toBe(true);
  });

  it("tolerates a null preset list and missing lightAnimations; detects the token", async () => {
    TokenMagic.getPresets = () => null;
    CONFIG.Canvas = {};
    canvas.tokens.placeables = [{ actor: { id: "act1" } }];
    const { d } = make({}, { tmfx: true });
    const ctx = await d._prepareContext({});
    expect(ctx.tmfxOptions).toEqual([{ value: "none", label: "EX2E.AnimaEffectNone" }]);
    expect(ctx.lightOptions).toHaveLength(1);
    expect(ctx.hasToken).toBe(true);
  });

  it("hasToken is false when the canvas has no token layer", () => {
    const { d } = make();
    canvas.tokens = undefined;
    expect(d._hasTokenOnScene()).toBe(false);
    expect(d._getActorToken()).toBeNull();
  });
});

describe("AnimaColorDialog._attachPartListeners", () => {
  it("wires effect/light/tmfx selects", () => {
    const { d } = make({ animaTmfxCustomParams: { burning: [{ a: 1 }] } });
    const mk = cls => fakeEl({ dataset: { tier: "burning" }, value: "v-" + cls });
    const effect = mk("effect"), light = mk("light"), tmfx = mk("tmfx");
    const html = { querySelectorAll: sel => ({
      "select.acd-effect-select": [effect], "select.acd-light-select": [light], "select.acd-tmfx-select": [tmfx],
    })[sel] ?? [] };
    d._attachPartListeners("form", html, {});
    effect.fire("change"); light.fire("change"); tmfx.fire("change");
    expect(d._effects.burning).toBe("v-effect");
    expect(d._lights.burning).toBe("v-light");
    expect(d._tmfxPresets.burning).toBe("v-tmfx");
    expect(d._tmfxCustomParams.burning).toBeNull();
    expect(d.render).toHaveBeenCalled();
  });
});

describe("AnimaColorDialog slot actions", () => {
  it("assignSlot fills the first empty slot once per colour", () => {
    const { d } = make();
    A.assignSlot.call(d, {}, { dataset: { hex: "#aaa" } });
    A.assignSlot.call(d, {}, { dataset: { hex: "#aaa" } });
    A.assignSlot.call(d, {}, { dataset: { hex: "#bbb" } });
    expect(d._slots).toEqual(["#aaa", "#bbb", null]);
    expect(d.render).toHaveBeenCalledTimes(2);
  });
  it("assignSlot ignores a missing hex and a full set", () => {
    const { d } = make({ animaColors: ["#1", "#2", "#3"] });
    A.assignSlot.call(d, {}, { dataset: {} });
    A.assignSlot.call(d, {}, { dataset: { hex: "#4" } });
    expect(d._slots).toEqual(["#1", "#2", "#3"]);
    expect(d.render).not.toHaveBeenCalled();
  });
  it("clearSlot removes a slot and compacts the rest", () => {
    const { d } = make({ animaColors: ["#1", "#2", "#3"] });
    A.clearSlot.call(d, {}, { dataset: { index: "0" } });
    expect(d._slots).toEqual(["#2", "#3", null]);
  });
  it("clearSlot ignores out-of-range or invalid indices", () => {
    const { d } = make({ animaColors: ["#1", null, null] });
    for (const index of ["3", "-1", "x"]) A.clearSlot.call(d, {}, { dataset: { index } });
    expect(d._slots).toEqual(["#1", null, null]);
    expect(d.render).not.toHaveBeenCalled();
  });
});

describe("AnimaColorDialog.editTmfxPreset", () => {
  const edit = (d, tier = "bonfire") => A.editTmfxPreset.call(d, {}, { dataset: { tier } });

  it("does nothing without a token", async () => {
    const { d } = make({}, { tmfx: true });
    await edit(d);
    expect(TokenMagic.filterEditor).not.toHaveBeenCalled();
    expect(d._lastEditedTier).toBeNull();
  });

  it("snapshots own filters, applies the scaled preset and opens the editor", async () => {
    const own = f("exalted2e-anima-0", { outerStrength: 1, tmFilterInternalId: "z" }, "i1");
    const token = makeToken([own, f("other", { foo: 1 }, "i2")]);
    canvas.tokens.placeables = [token];
    const { d } = make({ animaTmfxPresets: { bonfire: "Zap" } }, { tmfx: true });
    d._tmfxEditorHookId = 99;
    await edit(d, "bonfire");
    expect(Hooks.off).toHaveBeenCalledWith("closeApplication", 99);
    expect(d._lastEditedTier).toBe("bonfire");
    expect(d._tmfxSnapshotFilters).toEqual([{ outerStrength: 1, tmFilterInternalId: "z", filterId: "exalted2e-anima" }]);
    expect(TokenMagic.deleteFilters).toHaveBeenCalledWith(token, "exalted2e-anima-0");
    expect(TokenMagic.getPreset).toHaveBeenCalledWith("Zap");
    expect(TokenMagic.addFilters).toHaveBeenCalledWith(token, [{ outerStrength: 2, padding: 10, filterId: "exalted2e-anima-0" }]);
    expect(TokenMagic.filterEditor).toHaveBeenCalledWith(token);
    expect(d._tmfxEditorHookId).toBe(1);
  });

  it("re-applies stored custom params instead of the preset", async () => {
    const token = makeToken([]);
    canvas.tokens.placeables = [token];
    const { d } = make({ animaTmfxCustomParams: { totemic: [{ a: 1 }, { b: 2 }] } }, { tmfx: true });
    await edit(d, "totemic");
    expect(TokenMagic.getPreset).not.toHaveBeenCalled();
    expect(TokenMagic.addFilters).toHaveBeenCalledTimes(2);
    expect(TokenMagic.addFilters).toHaveBeenLastCalledWith(token, [{ b: 2, filterId: "exalted2e-anima-1" }]);
  });

  it("applies nothing for the none preset or an unknown preset", async () => {
    const token = makeToken([]);
    canvas.tokens.placeables = [token];
    const { d } = make({}, { tmfx: true });
    await edit(d, "burning");
    expect(TokenMagic.addFilters).not.toHaveBeenCalled();
    d._tmfxPresets.burning = "Missing";
    TokenMagic.getPreset = vi.fn(() => undefined);
    await edit(d, "burning");
    expect(TokenMagic.addFilters).not.toHaveBeenCalled();
  });

  it("keeps the first snapshot across repeated edits", async () => {
    const token = makeToken([]);
    canvas.tokens.placeables = [token];
    const { d } = make({}, { tmfx: true });
    d._tmfxSnapshotFilters = [{ keep: true }];
    await edit(d);
    expect(d._tmfxSnapshotFilters).toEqual([{ keep: true }]);
  });

  it("the closeApplication hook captures own + new user filters once the editor closes", async () => {
    const own   = f("exalted2e-anima-0", { outerStrength: 1, tmOrigin: "x" }, "i1");
    const token = makeToken([own]);
    canvas.tokens.placeables = [token];
    const { d } = make({}, { tmfx: true });
    await edit(d, "bonfire");
    // After the editor runs: a new user filter, a duplicate of it, a preexisting one, one lacking params.
    const userA = f("user-1", { glow: 3, tmFilterInternalId: "n1" }, "n1");
    const dupA  = f("user-2", { glow: 3, tmFilterInternalId: "n2" }, "n2");
    const noParams = { tmFilters: { tmFilterId: "u3", tmFilterInternalId: "n3" } };
    const before = f("user-0", { old: 1 }, "i1");
    token.state.filters = [own, userA, dupA, noParams, before];
    const hook = hooks.find(h => h.name === "closeApplication").fn;

    await hook({ constructor: { name: "SomethingElse" } });
    expect(d._tmfxCustomParams.bonfire).toBeNull();

    d.rendered = true;
    await hook({ constructor: { name: "FilterEditor" } });
    expect(Hooks.off).toHaveBeenCalledWith("closeApplication", 1);
    expect(d._tmfxEditorHookId).toBeNull();
    expect(d._tmfxCustomParams.bonfire).toEqual([
      { outerStrength: 1, filterId: "exalted2e-anima" },
      { glow: 3, filterId: "exalted2e-anima" },
    ]);
    expect(d.render).toHaveBeenCalled();
  });

  it("an empty capture clears custom params and does not render a closed dialog", async () => {
    const token = makeToken([]);
    canvas.tokens.placeables = [token];
    const { d } = make({ animaTmfxCustomParams: { totemic: null } }, { tmfx: true });
    await edit(d, "totemic");
    d.rendered = false;
    await hooks.find(h => h.name === "closeApplication").fn({ constructor: { name: "FilterSelector" } });
    expect(d._tmfxCustomParams.totemic).toBeNull();
    expect(d.render).not.toHaveBeenCalled();
    await hooks[0].fn({});   // constructor name missing entirely is ignored
  });
});

describe("AnimaColorDialog._onClose", () => {
  it("unregisters a pending editor hook", async () => {
    const { d } = make();
    d._tmfxEditorHookId = 7;
    await d._onClose({});
    expect(Hooks.off).toHaveBeenCalledWith("closeApplication", 7);
    expect(d._tmfxEditorHookId).toBeNull();
    Hooks.off.mockClear();
    await d._onClose({});
    expect(Hooks.off).not.toHaveBeenCalled();
  });
});

describe("AnimaColorDialog confirm / cancel", () => {
  it("without TokenMagic saves colours and glow/light effects", async () => {
    const { d, actor } = make({ animaColors: ["#1", null, null] });
    await A.confirm.call(d, {}, {});
    expect(actor.setFlag).toHaveBeenCalledWith("exalted2e", "animaColors", d._slots);
    expect(actor.setFlag).toHaveBeenCalledWith("exalted2e", "animaEffects", d._effects);
    expect(actor.setFlag).toHaveBeenCalledWith("exalted2e", "animaLightEffects", d._lights);
    expect(actor.setFlag).not.toHaveBeenCalledWith("exalted2e", "animaTmfxPresets", expect.anything());
    expect(d.close).toHaveBeenCalled();
  });

  it("with TokenMagic saves presets and custom params", async () => {
    const { d, actor } = make({}, { tmfx: true });
    await A.confirm.call(d, {}, {});
    expect(actor.setFlag).toHaveBeenCalledWith("exalted2e", "animaTmfxPresets", d._tmfxPresets);
    expect(actor.setFlag).toHaveBeenCalledWith("exalted2e", "animaTmfxCustomParams", d._tmfxCustomParams);
    expect(actor.setFlag).not.toHaveBeenCalledWith("exalted2e", "animaEffects", expect.anything());
  });

  it("falls back to reading the token when the hook missed the last edited tier", async () => {
    const own = f("exalted2e-anima-0", { outerStrength: 4, tmOrigin: "o", tmHide: true }, "i1");
    const token = makeToken([own, f("other", { x: 1 }, "i2"), f("exalted2e-anima-1", null, "i3")]);
    canvas.tokens.placeables = [token];
    const { d } = make({}, { tmfx: true });
    d._lastEditedTier = "burning";
    await A.confirm.call(d, {}, {});
    expect(d._tmfxCustomParams.burning).toEqual([{ outerStrength: 4, filterId: "exalted2e-anima" }]);
  });

  it("the fallback keeps null when the token has no anima filters, or no token exists", async () => {
    const token = makeToken([]);
    canvas.tokens.placeables = [token];
    const { d } = make({}, { tmfx: true });
    d._lastEditedTier = "burning";
    await A.confirm.call(d, {}, {});
    expect(d._tmfxCustomParams.burning).toBeNull();
    canvas.tokens.placeables = [];
    await A.confirm.call(d, {}, {});
    expect(d._tmfxCustomParams.burning).toBeNull();
  });

  it("cancel just closes when nothing was edited", async () => {
    const { d } = make({}, { tmfx: true });
    await A.cancel.call(d, {}, {});
    expect(TokenMagic.deleteFilters).not.toHaveBeenCalled();
    expect(d.close).toHaveBeenCalled();
  });

  it("cancel restores the snapshot filters", async () => {
    const token = makeToken([f("exalted2e-anima-0", {}, "i1")]);
    canvas.tokens.placeables = [token];
    const { d } = make({}, { tmfx: true });
    d._tmfxSnapshotFilters = [{ a: 1 }, { b: 2 }];
    await A.cancel.call(d, {}, {});
    expect(TokenMagic.deleteFilters).toHaveBeenCalledWith(token, "exalted2e-anima-0");
    expect(TokenMagic.addFilters).toHaveBeenCalledTimes(2);
    expect(d.close).toHaveBeenCalled();
  });

  it("cancel with an empty snapshot only clears filters; logs and still closes on failure", async () => {
    const token = makeToken([f("exalted2e-anima-0", {}, "i1")]);
    canvas.tokens.placeables = [token];
    const { d } = make({}, { tmfx: true });
    d._tmfxSnapshotFilters = [];
    await A.cancel.call(d, {}, {});
    expect(TokenMagic.addFilters).not.toHaveBeenCalled();

    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    TokenMagic.deleteFilters.mockRejectedValue(new Error("boom"));
    await A.cancel.call(d, {}, {});
    expect(err).toHaveBeenCalled();
    expect(d.close).toHaveBeenCalledTimes(2);
    err.mockRestore();
  });

  it("cancel without a token still closes", async () => {
    const { d } = make({}, { tmfx: true });
    d._tmfxSnapshotFilters = [];
    await A.cancel.call(d, {}, {});
    expect(d.close).toHaveBeenCalled();
  });
});

describe("AnimaColorDialog.open", () => {
  it("renders a per-actor dialog and ignores a missing actor", () => {
    const render = vi.spyOn(AnimaColorDialog.prototype, "render").mockImplementation(() => {});
    game.modules = { get: () => undefined };
    AnimaColorDialog.open(null);
    expect(render).not.toHaveBeenCalled();
    AnimaColorDialog.open(makeActor());
    expect(render).toHaveBeenCalledWith(true);
    render.mockRestore();
  });
});
