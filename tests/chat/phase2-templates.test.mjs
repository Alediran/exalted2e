// tests/chat/phase2-templates.test.mjs
// Static checks for the Phase 2 chat-card migrations. Each Phase 2 task adds
// its templates to MIGRATED and its deleted CSS selectors to CSS_GONE.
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

// template → strings that handlers / Quench tests depend on (hook classes, data-*, read elements)
const MIGRATED = {
  // ── Task 2: combat declarations ──
  "templates/chat/action-declared.hbs": [
    'family="combat"', 'cardClass="ex2e-action-card"',
  ],
  "templates/chat/flurry-declared.hbs": [
    'family="combat"', 'cardClass="ex2e-flurry-card"',
    // hooks/chat-cards.mjs:741 binds the button and reads its own data-*
    "btn-flurry-attack",
    'data-actor-id="{{@root.actorId}}"',
    'data-weapon-id="{{a.weaponId}}"',
    'data-mode-index="{{a.modeIndex}}"',
    "{{#each actions as |a i|}}", "{{add i 1}}",
    "flurry-card-action", "action-detail",
  ],
  "templates/chat/clinch-action.hbs": [
    'family="combat"',
    'cardClass=(concat "ex2e-clinch-action-card clinch-action-" subAction)',
    "clinch-action-desc",
  ],
  "templates/chat/clinch-established.hbs": [
    'family="combat"',
    'cardClass=(concat "ex2e-clinch-established-card " (ifThen established "clinch-success" "clinch-failed"))',
    "clinch-row", "clinch-label", "clinch-successes",
  ],
  "templates/chat/coordination-card.hbs": [
    'family="combat"', 'cardClass="ex2e-coordination-card"', "coord-target-row",
  ],
  "templates/chat/stunt-reward.hbs": [
    // tests/quench/_helpers/stunts.mjs:23 matches this class in message.content
    'family="roll"', 'cardClass="ex2e-stunt-reward-card"',
    "{{#each rewards as |r|}}", "stunt-reward-line", "stunt-reward-waste",
  ],
  // ── Task 3 ──
  "templates/chat/hazard-resistance.hbs": [
    // root class found by the resist handler (hooks/chat-cards.mjs, "Hazard Resistance Roll")
    'cardClass="ex2e-hazard-resistance-card"',
    "ex2e-hazard-resist-btn",
    'data-action="rollHazardResistance"',
    'data-actor-id="{{actorId}}"', 'data-region-id="{{regionId}}"',
    'data-behavior-id="{{behaviorId}}"', 'data-damage-pool="{{damagePool}}"',
    'data-trauma-type="{{traumaType}}"', 'data-resist-difficulty="{{difficulty}}"',
    // replaces the old .roll-flavor read (resolveHazardName)
    'data-hazard-name="{{hazardName}}"',
  ],
  "templates/chat/status-resist-card.hbs": [
    'cardClass="status-resist-card"',
    "btn-roll-resist",
    'data-target-id="{{targetActorId}}"', 'data-resist-pool="{{resistPool}}"',
    'data-on-fail="{{onFail}}"', 'data-status="{{status}}"',
  ],
  "templates/chat/affliction-card.hbs": [
    'cardClass="affliction-card"',
    "{{#each lines as |line|}}", "{{line}}",
    "{{#if warning}}",
  ],
  "templates/chat/shapeshift-card.hbs": [
    'cardClass="ex2e-shapeshift-card"',
    "{{#if isDBT}}", "{{toLabel}}", "{{targetName}}", "{{cost}}m",
  ],
  // ── Task 4 ──
  "templates/chat/mass-combat-result.hbs": [
    'family="combat"', 'cardClass="mass-combat-result"',
    // Exhaustion buttons: hooks/chat-cards.mjs binds [data-action='roll-exhaustion'], reads data-actor-id / data-charged
    'data-action="roll-exhaustion"', "mc-exhaustion-btn",
    'data-actor-id="{{attackerActorId}}"', 'data-charged="{{attackerCharged}}"',
    'data-actor-id="{{defenderActorId}}"', 'data-charged="false"',
    "{{#if showExhaustionButtons}}", "{{#if attackerIsUnit}}", "{{#if defenderIsUnit}}",
    // branches that must survive
    "{{#unless heroDefender}}", "{{#if magLostToDamage}}", "text=defChokepointLabel",
  ],
  "templates/chat/unit-action-result.hbs": [
    'family="combat"', 'cardClass="mass-combat-result unit-action"',
    '(eq actionKey "charge")', '(eq actionKey "change-formation")', '(eq actionKey "disengage")',
    '(eq actionKey "split")', '(eq actionKey "merge")', '(eq actionKey "rally")',
    '(eq actionKey "disband")', '(eq actionKey "exhaustion")', '(eq actionKey "signal")',
    '(eq actionKey "turn")',
    '(eq subEffect "organisation")', '(eq subEffect "numbers")',
    "{{signalText}}", "targetDiceDetails", "nowFatigued", "formation-tag", "hesitation-note",
    // bug fix: the formation key is shown through its label
    'localize (concat "EX2E.Formation" (capitalize newFormation))',
  ],
  "templates/chat/mass-guard-card.hbs": [
    'family="combat"', 'cardClass="ex2e-mass-guard-card"', "mass-guard-list", "{{#each names}}",
  ],
  // ── Task 5: sorcery ──
  "templates/chat/spell-attack-result.hbs": [
    'family="sorcery"', 'cardClass="ex2e-spell-attack-card"',
    "{{#each targetResults as |r|}}", "spell-attack-target-row",
    "{{@root.damageTypeLabel}}",
    // damage number and type label keep a space (old card printed "3Lethal")
    "{{damageSuccesses}} {{damageTypeLabel}}",
    '{{localize "EX2E.SpellAttackNoTargets"}}',
    '{{localize "EX2E.SpellAttackIgnoresArmorNote"}}',
  ],
  "templates/chat/demon-summon-result.hbs": [
    'family="sorcery"', 'cardClass="ex2e-demon-summon-card"',
    "{{demonName}}", "{{circleLabel}}", "{{pool}}", "{{successes}} / {{difficulty}}",
    "detail=outcomeText", '(localize "EX2E.CardBound")', '(localize "EX2E.CardNotBound")',
  ],
  "templates/chat/ghost-summon-result.hbs": [
    'family="sorcery"', 'cardClass="ex2e-ghost-summon-card"',
    "{{ghostName}}", "{{totalRounds}}", '{{localize "EX2E.CardRounds"}}',
    '(eq outcome "caster")', "detail=outcomeText",
  ],
  "templates/chat/thaumaturgy-result.hbs": [
    'family="sorcery"', 'cardClass="thaumaturgy-result"',
    "{{art}}", "{{artDegree}}", "{{localizeAttribute attribute}}", "{{difficulty}}",
    "{{{effectText}}}",
    '(localize "EX2E.ThaummSuccess")', '(localize "EX2E.ThaummBotch")', '(localize "EX2E.ThaummFailure")',
  ],
  // ── Task 6 ── anima, Limit and charm effects
  "templates/chat/limit-break-card.hbs": [
    'family="anima"',
    'cardClass="ex2e-limit-break-card"',          // hooks/chat-cards.mjs:712 querySelector
    'data-action="limitBreakFull"',               // hooks/chat-cards.mjs:716
    'data-action="limitBreakPartial"',            // hooks/chat-cards.mjs:718
    "{{{enrichedDescription}}}",
    'localize "EX2E.LimitBreakResolvedFull" value=virtueRating',
    'localize "EX2E.LimitBreakResolvedPartial"',
    'localize "EX2E.LimitBreakNoFlaw"',
  ],
  "templates/chat/resonance-eruption-card.hbs": [
    'family="anima"',
    'cardClass="resonance-eruption-card"',
    "img=actor.img",
    "{{essenceLevel}}",
  ],
  "templates/chat/resplendency-activation.hbs": [
    'family="charm"',
    'cardClass="resplendency-card"',
    "{{enduranceSpent}}", "{{enduranceLeft}}",
    "{{#if paradoxGained}}",
    "{{college}}", "{{keyword}}",
    "{{{description}}}",
  ],
  "templates/chat/resplendent-paradox.hbs": [
    'family="anima"',
    'cardClass="resplendent-paradox-card"',
    "{{#each triggerLabels as |t|}}",
    "{{identity}}", "{{dice}}", "{{gained}}", "{{total}}/10",
    "{{#if patternBite}}",
  ],
  "templates/chat/greater-sign-activation-card.hbs": [
    'family="charm"',
    'icon=(concat "fa-solid " icon)',
    'cardClass="sign-activation-card"',
    "btn-reverse-sign",                           // hooks/chat-cards.mjs:620 querySelector
    "{{#unless reversed}}",
  ],
  "templates/chat/act-of-villainy-card.hbs": [
    'family="anima"',
    'cardClass="ex2e-act-of-villainy-card"',      // hooks/chat-cards.mjs:2139 querySelector
    'data-action="rollActOfVillainy"',            // hooks/chat-cards.mjs:2143 and :2175
    "{{#each selectedVirtues as |v|}}",
    "{{pool}}",
    "{{#unless rolled}}",
  ],
  // ── Task 7 ── GM alerts and the rest
  "templates/chat/blasphemy-alert.hbs": [
    'family="gm"', "gm=true", 'cardClass="blasphemy-alert"',
    // Roll Sensing handler: hooks/chat-cards.mjs:2385-2394
    'data-action="rollBlasphemySensing"',
    'data-infernal-id="{{infernalId}}"', 'data-essence="{{essence}}"',
    // content rows (Quench CHAT-FAMILY-35 reads them)
    "blasphemy-row", "blasphemy-scene", "blasphemy-difficulty",
    "subtitle=infernalName", "{{charmName}}", "{{charmImg}}", "{{sceneName}}", "{{difficulty}}",
  ],
  "templates/chat/gremlin-syndrome-alert.hbs": [
    'family="gm"', "gm=true", 'cardClass="gremlin-syndrome-card"',
    // Convert handler: hooks/chat-cards.mjs:2222-2251
    'data-action="gremlinConvert"', 'data-actor-id="{{actorId}}"',
    "{{bodyText}}",
  ],
  "templates/chat/gm-roll-pool-card.hbs": [
    'family="roll"', 'cardClass="gm-roll-pool-card"',
    // Roll handler: hooks/chat-cards.mjs:2276
    "btn-gm-pool-roll",
    "{{traitList}}", "{{difficulty}}",
    "{{#each rolls as |r|}}", "gm-roll-result", "roller-name", "roll-successes", "pass-fail-label",
  ],
  "templates/chat/manse-construction-card.hbs": [
    'family="roll"', 'cardClass="manse-construction-card"',
    "title=title", "subtitle=(or subtitle actorName)",
    "{{#each lines}}", "{{#if warning}}", 'state="warning"',
  ],
};

// [css file, selector that must be gone after its card migrated]
const CSS_GONE = [
  // ── Task 2 ──
  ["styles/_chat.css", ".ex2e-flurry-card"],
  ["styles/_chat.css", ".ex2e-stunt-reward-card"],
  ["styles/_chat.css", ".pool-summary"],
  ["styles/_chat.css", ".result-label"],
  ["styles/_chat.css", ".success-label"],
  ["styles/_chat.css", ".failure-label"],
  ["styles/_chat.css", ".botch-label"],
  // ── Task 3 ──
  ["styles/_chat.css", ".status-resist-card"],
  ["styles/_chat.css", ".resist-body"],
  ["styles/_chat.css", ".btn-roll-resist"],
  // ── Task 4 ──
  ["styles/_actor-unit.css", ".mass-combat-result"],
  ["styles/_actor-unit.css", ".mc-result-box"],
  ["styles/_actor-unit.css", ".hesitation-note"],
  ["styles/_actor-unit.css", ".mc-fatigue-warning"],
  ["styles/_chat.css", ".mass-combat-result"],
  ["styles/_chat.css", ".mc-exhaustion-btn"],
  ["styles/_chat.css", ".mc-chokepoint-warning"],
  // ── Task 5: spell attack card (sheet-scoped chat rules, only used by spell-attack-result.hbs) ──
  ["styles/_items.css", ".spell-aoe-badge"],
  ["styles/_items.css", ".spell-attack-targets"],
  // ── Task 6 ──
  ["styles/_chat.css",   ".ex2e-limit-break-card"],
  ["styles/_chat.css",   ".ex2e-act-of-villainy-card"],
  ["styles/_chat.css",   ".sign-activation-card"],
  ["styles/_chat.css",   ".resonance-eruption-card"],
  ["styles/_chat.css",   ".ex2e-spell-cast-card .spell-"],   // shared block; last users leave in Tasks 5 and 6
  ["styles/_dialog.css", ".resplendent-paradox-card"],
  ["styles/_dialog.css", ".rparadox-triggers"],
  // ── Task 7 ──
  ["styles/_chat.css", "GM Roll Pool chat card"],
  ["styles/_chat.css", ".gm-roll-pool-card"],
  ["styles/_chat.css", ".gm-roll-info"],
  ["styles/_chat.css", ".gm-roll-action"],
  ["styles/_chat.css", ".gm-roll-result"],
  ["styles/_chat.css", ".btn-gm-pool-roll"],
  ["styles/_chat.css", ".pass-fail-label"],
  ["styles/_actor-character.css", ".gremlin-syndrome-card"],
  ["styles/_actor-character.css", ".gremlin-actions"],
];

describe("Phase 2 chat templates", () => {
  it("has at least one migrated template", () => {
    expect(Object.keys(MIGRATED).length).toBeGreaterThan(0);
  });
  for (const [file, hooks] of Object.entries(MIGRATED)) {
    describe(file, () => {
      const src = read(file);
      it("uses the ex2eCard shell", () => expect(src).toContain("{{#ex2eCard"));
      it("no longer uses the old card root or pill button", () => {
        expect(src).not.toContain("ex2e-roll-card");
        // whole class token only: btn-roll-damage etc. are hook classes
        expect(src).not.toMatch(/(?<![\w-])btn-roll(?![\w-])/);
      });
      it("keeps its handler / test hooks", () => {
        for (const h of hooks) expect(src, h).toContain(h);
      });
      it("styles every button with .ex2e-btn and sets type=button", () => {
        for (const b of src.match(/<button[^>]*>/g) ?? []) {
          expect(b, b).toMatch(/class="[^"]*\bex2e-btn\b/);
          expect(b, b).toContain('type="button"');
        }
      });
      it("every localize key exists in en and es", () => {
        const keys = [...src.matchAll(/localize\s+["'](EX2E\.[\w.]+)["']/g)].map(m => m[1]);
        const missing = keys.filter(k => !hasKey(LANG.en, k) || !hasKey(LANG.es, k));
        expect(missing).toEqual([]);
      });
    });
  }
});

describe("old Phase 2 card CSS is gone", () => {
  for (const [file, selector] of CSS_GONE) {
    it(`${file} drops ${selector}`, () => expect(read(file)).not.toContain(selector));
  }
});

describe("unit-action-result.hbs: Rally shows its roll once", () => {
  it("has a single diceDetails loop", () => {
    const src = read("templates/chat/unit-action-result.hbs");
    expect(src.match(/\{\{#each diceDetails/g)?.length).toBe(1);
  });
});

describe("item card tier tags use the shell chips and tokens", () => {
  const tpl = read("templates/chat/item-card.hbs");
  const css = read("styles/_items.css");
  it("renders tier tags as chips in a chips row", () => {
    expect(tpl).toContain('<div class="ex2e-card__chips">{{#each activation.tiersApplied}}');
    expect(tpl).toContain('class="ex2e-card__chip tier-applied-tag tier-type-{{this.type}}"');
  });
  it("colours tier tags with tokens only", () => {
    const rules = css.match(/\.tier-applied-tag[^{]*\{[^}]*\}/g) ?? [];
    expect(rules.length).toBe(2);
    for (const r of rules) expect(r, r).not.toMatch(/#[0-9a-f]{3,6}\b|rgba?\(/i);
  });
});

describe("every chat template uses the card shell", () => {
  const dir = path.join(ROOT, "templates/chat");
  const files = fs.readdirSync(dir).filter(f => f.endsWith(".hbs"));
  it("finds the chat templates", () => expect(files.length).toBeGreaterThan(30));
  for (const f of files) {
    it(`${f} uses {{#ex2eCard`, () => {
      expect(fs.readFileSync(path.join(dir, f), "utf8")).toContain("{{#ex2eCard");
    });
  }
});
