import { vi, describe, it, expect, afterEach } from "vitest";
import { VirtueFlawPickerDialog } from "../../module/dialogs/virtueflaw-picker-dialog.mjs";
import { fakeEl, fakeRoot } from "../_helpers/fake-dom.mjs";

const actions = VirtueFlawPickerDialog.DEFAULT_OPTIONS.actions;

function worldItem(over = {}) {
  return { type: "virtueflaw", uuid: "Item.w1", name: "Zeal", img: "z.png",
    system: { exaltType: "solar", baseVirtue: "conviction" }, ...over };
}

function installGame({ items = [], packs = [] } = {}) {
  game.items = { filter: fn => items.filter(fn) };
  game.packs = { filter: fn => packs.filter(fn) };
}

function make(options = {}) {
  const resolve = vi.fn();
  const d = new VirtueFlawPickerDialog(options, resolve);
  d.render = vi.fn(); d.close = vi.fn();
  return { d, resolve };
}

afterEach(() => { delete game.items; delete game.packs; });

describe("VirtueFlawPickerDialog constructor", () => {
  it("defaults to solar with no selection", () => {
    const { d } = make();
    expect(d._exaltType).toBe("solar");
    expect(d._selectedUuid).toBeNull();
    expect(d._search).toBe("");
  });
  it("accepts exaltType", () => {
    expect(make({ exaltType: "lunar" }).d._exaltType).toBe("lunar");
  });
});

describe("VirtueFlawPickerDialog._prepareContext", () => {
  it("collects world + compendium entries, filters by exalt type, sorts by name", async () => {
    const pack = {
      collection: "world.vf", metadata: { type: "Item", label: "My Pack" },
      getIndex: vi.fn().mockResolvedValue([
        { _id: "a1", type: "virtueflaw", name: "Arrogance", img: "a.png", system: { exaltType: "solar", baseVirtue: "valor" } },
        { _id: "a2", type: "charm", name: "Not VF", system: { exaltType: "solar" } },
        { _id: "a3", type: "virtueflaw", name: "Lunar one", uuid: "Compendium.x.Item.a3", system: { exaltType: "lunar" } },
        { _id: "a4", type: "virtueflaw", name: "Bare" },
      ]),
    };
    installGame({
      items: [worldItem({ name: "Zeal" }), worldItem({ type: "charm", name: "Skipped" })],
      packs: [pack, { collection: "x", metadata: { type: "Actor" }, getIndex: vi.fn() }],
    });
    const { d } = make();
    const ctx = await d._prepareContext({});
    expect(ctx.entries.map(e => e.name)).toEqual(["Arrogance", "Zeal"]);
    expect(ctx.entries[0].uuid).toBe("Compendium.world.vf.Item.a1");
    expect(ctx.entries[0].source).toBe("My Pack");
    expect(ctx.entries[1].source).toBe("EX2E.SourceWorld");
    expect(ctx.hasSelection).toBe(false);
    expect(ctx.splatTypes.length).toBeGreaterThan(0);
    expect(Object.keys(ctx.virtueLabels).length).toBeGreaterThan(0);
    expect(pack.getIndex).toHaveBeenCalledTimes(1);
    await d._prepareContext({});               // cached
    expect(pack.getIndex).toHaveBeenCalledTimes(1);
  });

  it("falls back to pack.collection when the label is missing", async () => {
    installGame({ packs: [{ collection: "w.p", metadata: { type: "Item" },
      getIndex: async () => [{ _id: "z", type: "virtueflaw", name: "N", system: { exaltType: "solar" } }] }] });
    const ctx = await make().d._prepareContext({});
    expect(ctx.entries[0].source).toBe("w.p");
  });

  it("applies case-insensitive search and marks the selected entry", async () => {
    installGame({ items: [worldItem({ name: "Zeal", uuid: "u1" }), worldItem({ name: "Pride", uuid: "u2" })] });
    const { d } = make();
    d._search = "ZE";
    d._selectedUuid = "u1";
    const ctx = await d._prepareContext({});
    expect(ctx.entries).toHaveLength(1);
    expect(ctx.entries[0]).toMatchObject({ name: "Zeal", selected: true });
    expect(ctx.hasSelection).toBe(true);
  });
});

describe("VirtueFlawPickerDialog._onRender", () => {
  it("wires exaltType change and search input to reset selection and re-render", () => {
    const { d } = make();
    const type = fakeEl(), search = fakeEl();
    d.element = fakeRoot({ "[name='exaltType']": type, "[name='search']": search });
    d._selectedUuid = "u";
    d._onRender({}, {});
    type.fire("change", { target: { value: "lunar" } });
    expect(d._exaltType).toBe("lunar");
    expect(d._selectedUuid).toBeNull();
    d._selectedUuid = "u";
    search.fire("input", { target: { value: "abc" } });
    expect(d._search).toBe("abc");
    expect(d._selectedUuid).toBeNull();
    expect(d.render).toHaveBeenCalledTimes(2);
  });

  it("tolerates missing inputs", () => {
    const { d } = make();
    d.element = fakeRoot();
    expect(() => d._onRender({}, {})).not.toThrow();
  });
});

describe("VirtueFlawPickerDialog actions", () => {
  it("selectEntry stores the uuid (or null) and re-renders", () => {
    const { d } = make();
    actions.selectEntry.call(d, {}, { dataset: { uuid: "U" } });
    expect(d._selectedUuid).toBe("U");
    actions.selectEntry.call(d, {}, { dataset: {} });
    expect(d._selectedUuid).toBeNull();
    expect(d.render).toHaveBeenCalledTimes(2);
  });

  it("confirmPick does nothing without a selection", () => {
    const { d, resolve } = make();
    actions.confirmPick.call(d, {}, {});
    expect(resolve).not.toHaveBeenCalled();
    expect(d.close).not.toHaveBeenCalled();
  });

  it("confirmPick resolves { uuid } and closes", () => {
    const { d, resolve } = make();
    d._selectedUuid = "U";
    actions.confirmPick.call(d, {}, {});
    expect(resolve).toHaveBeenCalledWith({ uuid: "U" });
    expect(d._resolved).toBe(true);
    expect(d.close).toHaveBeenCalled();
  });

  it("_onClose resolves null only when unresolved", () => {
    const a = make(); a.d._onClose({});
    expect(a.resolve).toHaveBeenCalledWith(null);
    const b = make(); b.d._resolved = true; b.d._onClose({});
    expect(b.resolve).not.toHaveBeenCalled();
  });

  it("prompt returns a promise", () => {
    expect(VirtueFlawPickerDialog.prompt({})).toBeInstanceOf(Promise);
  });
});
