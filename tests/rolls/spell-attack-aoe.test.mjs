import { vi, describe, it, expect, beforeAll, beforeEach } from "vitest";
import { rollSpellAttack } from "../../module/rolls/spell-attack.mjs";
import { evaluateCharmFormula } from "../../module/documents/item.mjs";
import { placeAreaTemplate } from "../../module/helpers/targeting.mjs";

vi.mock("../../module/rolls/exalted-roll.mjs", () => ({
  ExaltedRoll: class { constructor(opts) { this.opts = opts; } async evaluate() { return { successes: this.opts.pool > 6 ? 3 : 5 }; } }
}));
vi.mock("../../module/documents/item.mjs", () => ({ evaluateCharmFormula: vi.fn() }));
vi.mock("../../module/helpers/targeting.mjs", () => ({
  pickTargetActor: vi.fn().mockResolvedValue(null),
  placeAreaTemplate: vi.fn(),
  checkAttackRange: vi.fn().mockReturnValue(true),
}));

beforeAll(() => { foundry.applications.api.DialogV2 = { prompt: vi.fn() }; });
beforeEach(() => {
  vi.clearAllMocks();
  foundry.applications.api.DialogV2.prompt.mockResolvedValue({ stunt: 0, dvType: "dodge" });
  // pool 4, area size 8, damage 6
  evaluateCharmFormula.mockImplementation((f) => ({ "@pool": 4, "8": 8, "@dmg": 6 })[f] ?? 4);
  game.user.targets = { first: () => null };
});

const actor = { name: "Sorcerer", getRollData: () => ({}), system: {} };
const target = (name, dodge) => ({ name, type: "npc", currentDodgeDV: dodge, currentParryDV: 0,
  system: { combat: { soak: { lethal: 0 }, hardness: 0 } } });
const spell = (area) => ({ name: "Fireball", system: { spellAttack: {
  enabled: true, pool: "@pool", accuracy: 0, damage: "@dmg", overwhelming: 1, damageType: "lethal", area } } });

const cardData = () => foundry.applications.handlebars.renderTemplate.mock.calls.at(-1)[1];

describe("rollSpellAttack – area of effect", () => {
  it("places a template, hits every target inside and labels the area", async () => {
    placeAreaTemplate.mockResolvedValue({ targets: [target("A", 1), null, target("B", 9)] });
    await rollSpellAttack(actor, spell({ enabled: true, shape: "circle", size: "8" }));
    expect(placeAreaTemplate).toHaveBeenCalledWith(actor, { shape: "circle", size: "8" });
    const d = cardData();
    expect(d.isAoe).toBe(true);
    expect(d.targetResults.map(r => [r.targetName, r.hit])).toEqual([["A", true], ["B", false]]);
    expect(d.areaLabel).toBe("EX2E.AreaShapeCircle — 8 EX2E.SpellAttackAreaYards");
    expect(ChatMessage.create).toHaveBeenCalledTimes(1);
  });

  it("defaults the size to 5 when the spell omits it", async () => {
    placeAreaTemplate.mockResolvedValue({ targets: [] });
    evaluateCharmFormula.mockImplementation((f, _r, fallback) => (f === "5" ? fallback : 4));
    await rollSpellAttack(actor, spell({ enabled: true, shape: "circle", size: undefined }));
    expect(placeAreaTemplate).toHaveBeenCalledWith(actor, { shape: "circle", size: "5" });
  });

  it("tolerates a placement with no target list", async () => {
    placeAreaTemplate.mockResolvedValue({});
    await rollSpellAttack(actor, spell({ enabled: true, shape: "cone", size: "8" }));
    expect(cardData().targetResults).toEqual([]);
  });

  it("aborts without rolling when template placement is cancelled", async () => {
    placeAreaTemplate.mockResolvedValue(null);
    await rollSpellAttack(actor, spell({ enabled: true, shape: "circle", size: "8" }));
    expect(foundry.applications.api.DialogV2.prompt).not.toHaveBeenCalled();
    expect(ChatMessage.create).not.toHaveBeenCalled();
  });
});

describe("rollSpellAttack – stunt dialog", () => {
  function captureDialog() {
    return foundry.applications.api.DialogV2.prompt.mock.calls.at(-1)[0];
  }
  it("the OK callback reads the stunt and DV type from the form", async () => {
    await rollSpellAttack(actor, spell(null));
    const cfg = captureDialog();
    const form = { elements: { stunt: { value: "2" }, dvType: { value: "parry" } } };
    expect(cfg.ok.callback({}, { form })).toEqual({ stunt: 2, dvType: "parry" });
    expect(cfg.ok.callback({}, { form: { elements: {} } })).toEqual({ stunt: 0, dvType: "dodge" });
    expect(cfg.ok.callback({}, { form: { elements: { stunt: { value: "x" } } } })).toEqual({ stunt: 0, dvType: "dodge" });
  });
  it("offers the DV type picker only when there is a target", async () => {
    await rollSpellAttack(actor, spell(null));
    expect(captureDialog().content).not.toContain("dvType");
    game.user.targets = { first: () => ({ actor: target("T", 1) }) };
    await rollSpellAttack(actor, spell(null));
    expect(captureDialog().content).toContain("dvType");
    expect(captureDialog().content).toContain("<option value=\"3\">3");
  });
});
