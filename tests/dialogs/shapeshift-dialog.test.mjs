import { vi, describe, it, expect, afterEach } from "vitest";
import { ShapeshiftDialog } from "../../module/dialogs/shapeshift-dialog.mjs";
import { fakeEl, mockFormData } from "../_helpers/fake-dom.mjs";

const confirm = ShapeshiftDialog.DEFAULT_OPTIONS.actions.confirmShapeshift;

const form = (id, name, formType = "heartsblood") => ({ id, name, type: "form", system: { formType } });

function makeActor({ forms = [], knacks = [], spirit = "", active = "" } = {}) {
  const items = [...forms, ...knacks];
  return {
    system: { splat: { lunar: { spiritShapeFormId: spirit, activeFormId: active } } },
    itemTypes: { form: forms },
    items: Object.assign([...items], { get: id => items.find(i => i.id === id) }),
  };
}

function make(actorOpts) {
  const resolve = vi.fn();
  const d = new ShapeshiftDialog({ actor: makeActor(actorOpts) }, resolve);
  d.close = vi.fn();
  return { d, resolve };
}

let restore;
afterEach(() => restore?.());

describe("ShapeshiftDialog._prepareContext", () => {
  it("always offers the human guise at 1 mote", async () => {
    const ctx = await make({}).d._prepareContext({});
    expect(ctx.formOptions).toEqual([{ id: "", name: "EX2E.HumanShape", cost: 1 }]);
    expect(ctx.dbtOption).toBeNull();
    expect(ctx.dbtActive).toBe(false);
  });

  it("lists the spirit shape first at 1 mote and other forms at 3", async () => {
    const { d } = make({ forms: [form("f1", "Wolf"), form("f2", "Owl")], spirit: "f2" });
    const ctx = await d._prepareContext({});
    expect(ctx.formOptions.map(o => [o.id, o.cost])).toEqual([["", 1], ["f2", 1], ["f1", 3]]);
    expect(ctx.formOptions[1].name).toBe("EX2E.SpiritShape: Owl");
  });

  it("skips a spirit shape id that matches no form", async () => {
    const { d } = make({ forms: [form("f1", "Wolf")], spirit: "ghost" });
    const ctx = await d._prepareContext({});
    expect(ctx.formOptions.map(o => o.id)).toEqual(["", "f1"]);
  });

  it("offers the DBT warform at 5 motes only with an enabling knack, never in the normal list", async () => {
    const war = form("w1", "Warform", "warform");
    const knack = { type: "knack", system: { enablesDBT: true } };
    const { d } = make({ forms: [war, form("f1", "Wolf")], knacks: [knack], active: "w1" });
    const ctx = await d._prepareContext({});
    expect(ctx.dbtOption).toEqual({ id: "w1", name: "Warform", cost: 5 });
    expect(ctx.dbtActive).toBe(true);
    expect(ctx.formOptions.map(o => o.id)).toEqual(["", "f1"]);
  });

  it("hides DBT without the knack or without a warform", async () => {
    const war = form("w1", "Warform", "warform");
    expect((await make({ forms: [war] }).d._prepareContext({})).dbtOption).toBeNull();
    const knack = { type: "knack", system: { enablesDBT: true } };
    expect((await make({ knacks: [knack] }).d._prepareContext({})).dbtOption).toBeNull();
    const plain = { type: "knack", system: { enablesDBT: false } };
    expect((await make({ forms: [war], knacks: [plain] }).d._prepareContext({})).dbtOption).toBeNull();
  });

  it("falls back to filtering items when itemTypes is absent", async () => {
    const { d } = make({ forms: [form("f1", "Wolf")] });
    d._actor.itemTypes = undefined;
    const ctx = await d._prepareContext({});
    expect(ctx.formOptions.map(o => o.id)).toEqual(["", "f1"]);
  });
});

describe("ShapeshiftDialog confirm", () => {
  function run(actorOpts, data) {
    const { d, resolve } = make(actorOpts);
    d.element = { querySelector: () => fakeEl() };
    restore = mockFormData(data);
    confirm.call(d, {}, {});
    return { d, resolve };
  }

  it("recomputes the cost server-side for a normal form", () => {
    const { d, resolve } = run({ forms: [form("f1", "Wolf")] }, { targetFormId: "f1", cost: 0 });
    expect(resolve).toHaveBeenCalledWith({ targetFormId: "f1", cost: 3, targetFormType: "heartsblood" });
    expect(d.close).toHaveBeenCalled();
  });

  it("charges 1 for the spirit shape, 5 for a warform and 1 for the human guise", () => {
    expect(run({ forms: [form("f1", "Wolf")], spirit: "f1" }, { targetFormId: "f1" }).resolve)
      .toHaveBeenCalledWith({ targetFormId: "f1", cost: 1, targetFormType: "heartsblood" });
    expect(run({ forms: [form("w", "War", "warform")] }, { targetFormId: "w" }).resolve)
      .toHaveBeenCalledWith({ targetFormId: "w", cost: 5, targetFormType: "warform" });
    expect(run({}, {}).resolve).toHaveBeenCalledWith({ targetFormId: "", cost: 1, targetFormType: "" });
  });

  it("resolves null when closed without confirming, and not after confirming", () => {
    const a = make({});
    a.d._onClose({});
    expect(a.resolve).toHaveBeenCalledWith(null);
    const b = run({}, {});
    b.d._onClose({});
    expect(b.resolve).toHaveBeenCalledTimes(1);
  });
});

describe("ShapeshiftDialog.prompt", () => {
  it("renders and resolves via the dialog", async () => {
    const spy = vi.spyOn(ShapeshiftDialog.prototype, "render").mockImplementation(function () { this._onClose({}); });
    await expect(ShapeshiftDialog.prompt({ actor: makeActor() })).resolves.toBeNull();
    expect(spy).toHaveBeenCalledWith({ force: true });
    spy.mockRestore();
  });
});
