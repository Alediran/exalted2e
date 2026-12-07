// tests/chat/resist-card-state.test.mjs
// Static checks: resist and sensing buttons carry data-card-state, so the
// state survives a re-render (helpers/card-state.mjs, applied by the render hook).
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = rel => fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");
const LANG = {
  en: JSON.parse(read("lang/en.json")),
  es: JSON.parse(read("lang/es.json")),
};
const getKey = (obj, key) => key.split(".").reduce((o, k) => (o && typeof o === "object" ? o[k] : undefined), obj);

const DONE_LABEL = 'data-done-label="{{localize "EX2E.Rolled"}}"';

const TEMPLATES = {
  "templates/chat/blasphemy-alert.hbs": ['data-card-state="sensing-rolled"', DONE_LABEL],
  "templates/chat/hazard-resistance.hbs": ['data-card-state="resisted.{{actorId}}"', DONE_LABEL],
  "templates/chat/status-resist-card.hbs": [
    'data-card-state="resisted.{{targetActorId}}"', DONE_LABEL,
    "{{resistDice}}", 'data-tooltip="{{resistPool}}"',
    // the handler still reads the raw formula
    'data-resist-pool="{{resistPool}}"',
  ],
};

describe("resist and sensing templates", () => {
  for (const [file, needles] of Object.entries(TEMPLATES)) {
    it(`${file} carries the card-state markup`, () => {
      const src = read(file);
      for (const n of needles) expect(src, n).toContain(n);
    });
  }
});

describe("resist and sensing handlers", () => {
  const src = read("module/hooks/chat-cards.mjs");
  it("the three socket-aware handlers keep the in-flight entry until the flag lands", () => {
    expect((src.match(/keepUntilSet: viaSocket/g) ?? []).length).toBeGreaterThanOrEqual(3);
    expect((src.match(/=== "socket"/g) ?? []).length).toBeGreaterThanOrEqual(3);
  });
  it("Blasphemy sensing stores its state", () => {
    expect(src).toContain('setCardState(message, "sensing-rolled")');
  });
  it("hazard resist no longer swaps the button for a DOM-only span", () => {
    expect(src).not.toContain('class="ex2e-rolled"');
  });
  it("status resist card speaks as the target", () => {
    const fn = src.slice(src.indexOf("export async function _postStatusResistCard"));
    expect(fn.slice(0, fn.indexOf("\n}\n"))).toContain("ChatMessage.getSpeaker({ actor: target })");
  });
});

describe("no-GM check before rolling", () => {
  const src = read("module/hooks/chat-cards.mjs");
  const CHECK = '!message.canUserModify(game.user, "update") && !game.users.activeGM';
  const WARN = 'ui.notifications.warn(game.i18n.localize("EX2E.CardStateNoGM"))';
  // Slice from the begin call to the roll that follows it.
  const handler = (begin, roll) => {
    const s = src.indexOf(begin);
    expect(s, begin).toBeGreaterThan(-1);
    const e = src.indexOf(roll, s);
    expect(e, roll).toBeGreaterThan(s);
    return src.slice(Math.max(0, s - 400), e);
  };
  const cases = {
    "status resist": ["if (!beginCardAction(message, stateKey)) return;\n      btn.disabled = true;", "await roll.evaluate()"],
    "exhaustion": ["if (stateKey && !beginCardAction(message, stateKey)) return;", "await rollExhaustion("],
    "hazard resist": ["if (!beginCardAction(message, stateKey)) return;\n\n      let rolled", "ExaltedRoll.rollAttributeAbility("],
    "Blasphemy sensing": ['if (!beginCardAction(message, "sensing-rolled")) return;', "await rollBlasphemySensing("],
  };
  for (const [name, [begin, roll]] of Object.entries(cases)) {
    it(`${name} warns and returns when nobody can write the state`, () => {
      const h = handler(begin, roll);
      expect(h).toContain(CHECK);
      expect(h).toContain(WARN);
    });
  }
  for (const lang of ["en", "es"]) {
    it(`${lang} has EX2E.CardStateNoGM`, () => {
      expect(typeof getKey(LANG[lang], "EX2E.CardStateNoGM")).toBe("string");
    });
  }
});

describe("resist lang keys", () => {
  for (const lang of ["en", "es"]) {
    it(`${lang} has EX2E.StatusResistAutoFail with {name} and {status}`, () => {
      const v = getKey(LANG[lang], "EX2E.StatusResistAutoFail");
      expect(typeof v).toBe("string");
      expect(v).toContain("{name}");
      expect(v).toContain("{status}");
    });
  }
});
