// tests/chat/mass-villainy-sign-bugfix.test.mjs
// Bug fixes for the mass combat, Act of Villainy and Greater Sign chat cards.
// Static template/source checks plus the pure helpers each fix adds.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isValidCardStateKey } from "../../module/helpers/card-state.mjs";
import { computeHealthAfterRout } from "../../module/rolls/mass-combat-math.mjs";
import { buildActOfVillainyCardContext } from "../../module/hooks/_chat-card-helpers.mjs";
import { GREATER_SIGN_ICONS, greaterSignCardContext } from "../../module/helpers/character-sheet-helpers.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = rel => fs.readFileSync(path.join(ROOT, rel), "utf8");
const LANG = {
  en: JSON.parse(read("lang/en.json")),
  es: JSON.parse(read("lang/es.json")),
};
/** Source text from `from` (included) up to the next `to` (excluded). */
const slice = (src, from, to) => {
  const a = src.indexOf(from);
  const b = a < 0 ? -1 : src.indexOf(to, a + from.length);
  if (a < 0 || b < 0) throw new Error(`markers not found: ${from} / ${to}`);
  return src.slice(a, b);
};
const count = (src, needle) => src.split(needle).length - 1;

describe("Mass combat: Exhaustion buttons keep their done state", () => {
  const tpl = read("templates/chat/mass-combat-result.hbs");

  it("each Exhaustion button has its own card-state key and a done label", () => {
    expect(tpl).toContain('data-card-state="exhaustion.{{attackerActorId}}"');
    expect(tpl).toContain('data-card-state="exhaustion.{{defenderActorId}}"');
    expect(count(tpl, 'data-done-label="{{localize "EX2E.ExhaustionRolled"}}')).toBe(2);
  });

  it("the key is valid for a real 16-character actor id", () => {
    expect(isValidCardStateKey("exhaustion.a1B2c3D4e5F6g7H8")).toBe(true);
  });

  it("the click handler stores the state after the roll succeeds", () => {
    const handler = slice(read("module/hooks/chat-cards.mjs"),
      "// ── Exhaustion button handler", "// ── GM Roll Pool card");
    expect(handler).toContain("btn.dataset.cardState");
    expect(handler).toContain("await setCardState(message, stateKey)");
    expect(handler).toContain("keepUntilSet: viaSocket");
    expect(handler.indexOf("await rollExhaustion(")).toBeLessThan(handler.indexOf("await setCardState("));
  });

  it("the click handler uses the in-flight guard", () => {
    const handler = slice(read("module/hooks/chat-cards.mjs"),
      "// ── Exhaustion button handler", "// ── GM Roll Pool card");
    expect(handler).toContain("beginCardAction(message, stateKey)");
    expect(handler).toContain("let rolled = false;");
    expect(handler).toContain("if (!rolled)");
    expect(handler).toContain("endCardAction(message, stateKey,");
  });

  it("EX2E.ExhaustionRolled exists in both languages", () => {
    expect(LANG.en.EX2E.ExhaustionRolled).toBeTruthy();
    expect(LANG.es.EX2E.ExhaustionRolled).toBeTruthy();
  });
});

describe("Mass combat: the Health row shows the post-damage value", () => {
  it("computeHealthAfterRout keeps the post-damage health when the rout holds", () => {
    expect(computeHealthAfterRout(3, 5, true)).toBe(3);
  });

  it("computeHealthAfterRout resets the track to max when the rout fails", () => {
    expect(computeHealthAfterRout(3, 5, false)).toBe(5);
  });

  it("both attack paths keep the post-damage health for the card", () => {
    const src = read("module/rolls/mass-combat-roll.mjs");
    expect(count(src, "state.healthAfterDamage = newHealth;")).toBe(2);
    expect(count(src, "computeHealthAfterRout(state.healthAfterDamage, def.health.max, state.routHolds)")).toBe(2);
    expect(src).not.toContain("state.healthAfter = def.health.max");
  });

  it("the Health row reads the post-damage value and the rout section shows the reset", () => {
    const tpl = read("templates/chat/mass-combat-result.hbs");
    expect(tpl).toContain("{{healthBefore}} → {{healthAfterDamage}}");
    expect(tpl).not.toContain("{{healthBefore}} → {{healthAfter}}<");
    const rout = slice(tpl, "{{#if magLostToDamage}}", "{{#if routHolds}}");
    expect(rout).toContain("{{#unless routHolds}}");
    expect(rout).toContain('{{localize "EX2E.MassCombatHealthReset"}}');
    expect(rout).toContain("{{healthAfter}}");
  });

  it("EX2E.MassCombatHealthReset exists in both languages", () => {
    expect(LANG.en.EX2E.MassCombatHealthReset).toBeTruthy();
    expect(LANG.es.EX2E.MassCombatHealthReset).toBeTruthy();
  });
});

describe("Act of Villainy: the card is re-rendered as rolled", () => {
  const aov = {
    actorId: "qActor0000000001", actorName: "Q Villain", pool: 5, stunt: 1,
    selectedVirtues: [{ key: "valor", label: "EX2E.VirtueValor", value: 3 }], rolled: false,
  };

  it("buildActOfVillainyCardContext copies the creation fields and sets rolled", () => {
    expect(buildActOfVillainyCardContext(aov, { rolled: true })).toEqual({
      actorName: "Q Villain", selectedVirtues: aov.selectedVirtues, stunt: 1, pool: 5, rolled: true,
    });
  });

  it("buildActOfVillainyCardContext has safe defaults", () => {
    expect(buildActOfVillainyCardContext({})).toEqual({
      actorName: "", selectedVirtues: [], stunt: 0, pool: 0, rolled: false,
    });
  });

  it("_resolveActOfVillainy re-renders the card content with the same template", () => {
    const fn = slice(read("module/hooks/chat-cards.mjs"),
      "export async function _resolveActOfVillainy", "// ── Attack-success hook helper");
    expect(fn).toContain('"systems/exalted2e/templates/chat/act-of-villainy-card.hbs"');
    expect(fn).toContain("buildActOfVillainyCardContext(aov, { rolled: true })");
    expect(fn).toMatch(/message\.update\(\{\s*content,/);
  });
});

describe("Greater Sign: the card is re-rendered as reversed", () => {
  it("greaterSignCardContext uses the caste icon", () => {
    expect(greaterSignCardContext({ name: "Q Sign", system: { caste: "battles" } }, { reversed: true }))
      .toEqual({ name: "Q Sign", icon: "fa-mars", reversed: true });
    expect(GREATER_SIGN_ICONS.journeys).toBe("fa-route");
  });

  it("greaterSignCardContext falls back to fa-star and reversed false", () => {
    expect(greaterSignCardContext({ name: "Q Sign", system: {} }))
      .toEqual({ name: "Q Sign", icon: "fa-star", reversed: false });
  });

  it("the template renders a disabled reversed button when reversed", () => {
    const tpl  = read("templates/chat/greater-sign-activation-card.hbs");
    const done = slice(tpl, "{{else}}", "{{/unless}}");
    expect(done).toContain("btn-reverse-sign is-reversed");
    expect(done).toContain("disabled");
    expect(done).toContain('{{localize "EX2E.GreaterSignReversed"}}');
  });

  it("the Reverse handler re-renders the content", () => {
    const h = slice(read("module/hooks/chat-cards.mjs"),
      "export async function applyGreaterSignReverse", "export async function requestGreaterSignReverse");
    expect(h).toContain("_renderGreaterSignCard(item, { reversed: true })");
    expect(h).toMatch(/fresh\.update\(\{\s*content,/);
  });

  it("activation and reverse share one renderer", () => {
    const src = read("module/sheets/actor/character-sheet.mjs");
    expect(src).toContain("export async function _renderGreaterSignCard(");
    const act = slice(src, "export async function _activateGreaterSign", "export async function _deactivateGreaterSign");
    expect(act).toContain("await _renderGreaterSignCard(item, { reversed: false })");
  });
});

describe("Card update permission guard", () => {
  const cc = read("module/hooks/chat-cards.mjs");
  const sign = slice(cc, "// ── Reverse Greater Sign activation", "// ── Reverse spell cast");

  it("Greater Sign Reverse asks for a GM proxy instead of failing for a non-author", () => {
    expect(sign).toContain('canUserModify(game.user, "update")');
    expect(sign).toContain("requestGreaterSignReverse(message)");
    expect(sign).toContain("EX2E.CardStateNoGM");
    expect(sign).not.toContain("EX2E.CardCannotUpdate");
    expect(sign).toContain("Greater Sign reverse failed");
  });

  it("the GM-side reverse checks ownership before any refund", () => {
    const g = slice(cc, "export async function applyGreaterSignReverse", "export async function requestGreaterSignReverse");
    expect(g).toContain("canReverseSign(");
    expect(g.indexOf("canReverseSign(")).toBeLessThan(g.indexOf("_reverseGreaterSignActivation(actor, item)"));
  });

  it("Act of Villainy click checks for a GM before the roll and uses the proxy", () => {
    const h = slice(cc, "[data-action='rollActOfVillainy']", "if (aov?.rolled)");
    expect(h).toContain('canUserModify(game.user, "update")');
    expect(h).toContain("EX2E.CardStateNoGM");
    expect(h).toContain("requestActOfVillainyResult(message");
    expect(h).not.toContain("EX2E.CardCannotUpdate");
    expect(h).toContain("let rolled = false;");
    expect(h.indexOf("EX2E.CardStateNoGM")).toBeLessThan(h.indexOf("roll.evaluate()"));
  });

  it("EX2E.CardCannotUpdate exists in both languages", () => {
    expect(LANG.en.EX2E.CardCannotUpdate).toBeTruthy();
    expect(LANG.es.EX2E.CardCannotUpdate).toBeTruthy();
  });
});
