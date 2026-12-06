// tests/chat/phase1b-templates.test.mjs
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = rel => fs.readFileSync(path.join(ROOT, rel), "utf8");
const LANG = {
  en: JSON.parse(read("lang/en.json")),
  es: JSON.parse(read("lang/es.json")),
};
/** Resolve "EX2E.A.B" in a nested lang object. */
const hasKey = (obj, key) => key.split(".").reduce((o, k) => (o && typeof o === "object" ? o[k] : undefined), obj) !== undefined;

describe("Phase 1b lang keys", () => {
  for (const key of ["EX2E.CardBotch", "EX2E.CardKnockback"]) {
    it(`${key} exists in en and es`, () => {
      expect(hasKey(LANG.en, key), `en ${key}`).toBe(true);
      expect(hasKey(LANG.es, key), `es ${key}`).toBe(true);
    });
  }
});
// template → strings that handlers / Quench tests depend on
const MIGRATED = {
  "templates/chat/attack-result.hbs": [
    // outer wrapper + root data read by hooks/chat-cards.mjs (closest(".ex2e-attack-card").dataset)
    'class="ex2e-attack-card"',
    'data-actor-id="{{actorId}}"', 'data-target-id="{{targetId}}"',
    'data-damage-pool="{{rawDamagePool}}"', 'data-damage-type="{{damageType}}"',
    'data-overwhelming="{{overwhelming}}"', 'data-post-soak-dice="{{postSoakDamageDice}}"',
    'data-minimum-damage="{{minimumDamage}}"', 'data-raw-damage-bonus="{{rawDamageBonus}}"',
    'data-post-soak-damage-multiplier="{{postSoakDamageMultiplier}}"',
    'data-damage-success-multiplier="{{damageSuccessMultiplier}}"',
    'data-ignore-soak="{{ignoreSoak}}"', 'data-harm-immaterial="{{harmImmaterial}}"',
    'data-spirit-aggravated-damage="{{spiritAggravatedDamage}}"',
    // buttons and inputs with handlers
    "btn-defend", 'data-defense-type="dodge"', 'data-defense-type="parry"', "is-nullified",
    "manual-dv-input", "btn-resolve-manual",
    "btn-attacker-reroll", "btn-attacker-pass", "btn-defender-reroll", "btn-defender-pass",
    "btn-counterattack", "btn-skip-counterattack", "btn-homing-reattack",
    "btn-roll-damage", 'class="soak-input"',
    "btn-apply-damage", 'data-damage="{{damageResult.rawDamage}}"',
    'data-damage-type="{{damageResult.damageType}}"', 'data-target-id="{{damageResult.targetId}}"',
    'data-effective-pool="{{damageResult.effectivePool}}"',
    "area-target-row", "btn-roll-area-resist", "btn-apply-area-damage", "btn-remove-area-template",
    'data-region-id="{{regionId}}"', "data-resist-successes", "data-resist-effect",
    "knockback-resolution", "btn-knockdown-resist",
  ],
  "templates/chat/social-attack-card.hbs": [
    'cardClass="social-attack-card"',
    "btn-social-step2", "btn-social-resist", 'data-wp="{{wpToResist}}"', "btn-social-accept",
    "btn-motivation-refuse", "btn-motivation-break", "btn-social-reverse", "btn-social-disbelieve",
  ],
};

describe("Phase 1b chat templates", () => {
  for (const [file, hooks] of Object.entries(MIGRATED)) {
    describe(file, () => {
      const src = read(file);
      it("uses the ex2eCard shell", () => expect(src).toContain("{{#ex2eCard"));
      it("no longer uses the old card root or pill button", () => {
        expect(src).not.toContain("ex2e-roll-card");
        // whole class token only: btn-roll-damage / btn-roll-area-resist are hook classes
        expect(src).not.toMatch(/(?<![\w-])btn-roll(?![\w-])/);
        expect(src).not.toContain("exc-bonus-row");
      });
      it("keeps its handler / test hooks", () => {
        for (const h of hooks) expect(src, h).toContain(h);
      });
      it("styles every button with .ex2e-btn and sets type=button", () => {
        const buttons = src.match(/<button[^>]*>/g) ?? [];
        expect(buttons.length).toBeGreaterThan(0);
        for (const b of buttons) {
          expect(b, b).toMatch(/class="[^"]*\bex2e-btn\b/);
          expect(b, b).toContain('type="button"');
        }
      });
      it("every localize key exists in en and es", () => {
        const keys = [...src.matchAll(/localize\s+["'](EX2E\.[\w.]+)["']/g)].map(m => m[1]);
        expect(keys.length).toBeGreaterThan(0);
        const missing = keys.filter(k => !hasKey(LANG.en, k) || !hasKey(LANG.es, k));
        expect(missing).toEqual([]);
      });
    });
  }
});

describe("old attack / social card CSS is gone", () => {
  const chat   = read("styles/_chat.css");
  const dialog = read("styles/_dialog.css");
  it("drops the attack card, knockback and exc-bonus-row rules", () => {
    expect(chat).not.toContain(".ex2e-attack-card");
    expect(chat).not.toContain(".knockback-resolution");
    expect(chat).not.toContain(".stun-resolution");
    expect(dialog).not.toContain(".exc-bonus-row");
  });
  it("drops the social card rules", () => {
    expect(chat).not.toContain(".social-attack-card");
  });
});

describe("area resist and social Reverse regressions", () => {
  it("binds every area Roll Resist button and falls back to the card's message id", () => {
    const js = read("module/hooks/chat-cards.mjs");
    expect(js).toContain('querySelectorAll?.(".btn-roll-area-resist")');
    expect(js).not.toContain('querySelector?.(".btn-roll-area-resist")');
    expect(js).toContain("btn.dataset.messageId || message.id");
  });
  it("renders the social Reversed banner outside the resolution block", () => {
    const src = read("templates/chat/social-attack-card.hbs");
    const banner = src.indexOf('localize "EX2E.SocialAttackReversed"');
    expect(banner).toBeGreaterThan(-1);
    expect(banner).toBeLessThan(src.indexOf("{{#if step2Resolved}}"));
  });
});
