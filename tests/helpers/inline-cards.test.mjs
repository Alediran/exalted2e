import { describe, it, expect } from "vitest";
import {
  buildOathSanctifiedHtml, buildOathBotchHtml, buildNpcAttackHtml, buildItemChatHtml,
  buildMassCombatActionHtml, buildAreaResistHtml,
} from "../../module/helpers/inline-cards.mjs";
import { escapeHtml } from "../../module/helpers/chat-card.mjs";
import { makeI18n } from "./_lang.mjs";

const en = makeI18n("en");

describe("buildOathSanctifiedHtml", () => {
  it("builds a charm-family card with the localized sentence", () => {
    const html = buildOathSanctifiedHtml(
      { actorName: "Ana", targetNames: "Bo, Cy", description: "never lie" }, en);
    expect(html).toContain("ex2e-card ex2e-card--charm");
    expect(html).toContain("ex2e-oath-card");
    expect(html).toContain(en.localize("EX2E.OathSanctifiedTitle"));
    expect(html).toContain("Ana has sanctified an oath with Bo, Cy.");
    expect(html).toContain("never lie");
    expect(html).toContain("ex2e-card__section");
  });
  it("has no description section when the description is empty", () => {
    const html = buildOathSanctifiedHtml({ actorName: "Ana", targetNames: "Bo", description: "" }, en);
    expect(html).not.toContain("ex2e-card__section");
  });
  it("escapes names and the description", () => {
    const html = buildOathSanctifiedHtml(
      { actorName: "<i>A</i>", targetNames: "B&C", description: "<script>x</script>" }, en);
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<i>A</i>");
    expect(html).toContain("B&amp;C");
  });
});

describe("buildOathBotchHtml", () => {
  it("keeps the old hook class and adds a botch banner with the dice count", () => {
    const html = buildOathBotchHtml({ actorName: "Ana", descriptions: "never lie", n: 2 }, en);
    expect(html).toContain("ex2e-oath-botch-card");
    expect(html).toContain("ex2e-card__banner--botch");
    expect(html).toContain("−2");
    expect(html).toContain(escapeHtml(en.localize("EX2E.OathBotchCardTitle")));
    expect(html).toContain("Heaven imposes 2 botch dice");
    expect(html).toContain("never lie");
  });
  it("escapes the oath descriptions (the old card did not)", () => {
    const html = buildOathBotchHtml({ actorName: "Ana", descriptions: "<img src=x onerror=1>", n: 1 }, en);
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });
});

const NPC = {
  actorName: "Ghoul", attackName: "Claw", pool: 8, woundPenalty: 0, successes: 5,
  targetName: "Bo", targetDV: 3, hit: true, hardnessStops: false,
  rawPool: 7, dmgType: "L", targetHardness: 0, targetSoak: 3, finalDamage: 4,
};

describe("buildNpcAttackHtml", () => {
  it("hit: combat card with a success banner and the soak line, no inline colours", () => {
    const html = buildNpcAttackHtml(NPC, en);
    expect(html).toContain("ex2e-card ex2e-card--combat");
    expect(html).toContain("ex2e-npc-attack-card");
    expect(html).toContain("ex2e-card__banner--success");
    expect(html).toContain(">Hit<");
    expect(html).toContain("Raw 7L − soak 3 = 4L");
    expect(html).toContain("Claw");
    expect(html).toContain("Ghoul");
    expect(html).toContain("Bo");
    expect(html).not.toContain("style=");
    expect(html).not.toContain("undefined");
  });
  it("hit stopped by hardness shows the hardness line", () => {
    const html = buildNpcAttackHtml({ ...NPC, hardnessStops: true, rawPool: 3, targetHardness: 4, finalDamage: 0 }, en);
    expect(html).toContain("Raw 3L — stopped by Hardness 4");
    expect(html).not.toContain("soak");
  });
  it("miss: failure banner and no damage line", () => {
    const html = buildNpcAttackHtml({ ...NPC, hit: false, successes: 1 }, en);
    expect(html).toContain("ex2e-card__banner--failure");
    expect(html).toContain(">Miss<");
    expect(html).not.toContain("banner-detail");
  });
  it("shows the wound penalty next to the pool", () => {
    const html = buildNpcAttackHtml({ ...NPC, woundPenalty: 2, pool: 6 }, en);
    expect(html).toContain("6 (−2 Wound Penalty)");
  });
  it("escapes names", () => {
    const html = buildNpcAttackHtml({ ...NPC, actorName: "<b>X</b>", targetName: "A&B" }, en);
    expect(html).not.toContain("<b>X</b>");
    expect(html).toContain("A&amp;B");
  });
});

describe("buildItemChatHtml", () => {
  const ITEM = {
    itemName: "Fiery Fist", itemImg: "icons/svg/sun.svg", itemType: "charm",
    actorName: "Ghoul", typeLabel: "Charm",
    powersHtml: "<p>Burns <em>hot</em>.</p>", descriptionHtml: "<p>Long text.</p>",
  };
  it("charm: charm family, image, name, actor and type subtitle, old hook class", () => {
    const html = buildItemChatHtml(ITEM, en);
    expect(html).toContain("ex2e-card ex2e-card--charm");
    expect(html).toContain("ex2e-item-card");
    expect(html).toContain('<img src="icons/svg/sun.svg"');
    expect(html).toContain("Fiery Fist");
    expect(html).toContain("Ghoul · Charm");
  });
  it("other item types use the roll family", () => {
    expect(buildItemChatHtml({ ...ITEM, itemType: "weapon" }, en)).toContain("ex2e-card--roll");
  });
  it("keeps the enriched HTML of powers and description, powers under a label", () => {
    const html = buildItemChatHtml(ITEM, en);
    expect(html).toContain("<p>Burns <em>hot</em>.</p>");
    expect(html).toContain("<p>Long text.</p>");
    expect(html).toContain(en.localize("EX2E.ItemCardPowers"));
  });
  it("drops empty sections", () => {
    const html = buildItemChatHtml({ ...ITEM, powersHtml: "", descriptionHtml: "" }, en);
    expect(html).not.toContain("ex2e-card__section");
  });
  it("escapes the item name", () => {
    const html = buildItemChatHtml({ ...ITEM, itemName: "<script>x</script>" }, en);
    expect(html).not.toContain("<script>");
  });
});

describe("buildMassCombatActionHtml", () => {
  it("action without a roll: card with the action as title, the unit as subtitle, no banner", () => {
    const html = buildMassCombatActionHtml({ unitName: "Legion", actionLabel: "Guard" });
    expect(html).toContain("ex2e-card ex2e-card--combat");
    expect(html).toContain("mass-combat-action-card");
    expect(html).toContain("Guard");
    expect(html).toContain("Legion");
    expect(html).not.toContain("ex2e-card__banner");
  });
  it("success: success banner with the roll summary as detail", () => {
    const html = buildMassCombatActionHtml({
      unitName: "Legion", actionLabel: "Rally", success: true, outcome: "Rally Succeeds",
      summary: "4 successes vs difficulty 3", formationLabel: "",
    });
    expect(html).toContain("ex2e-card__banner--success");
    expect(html).toContain("Rally Succeeds");
    expect(html).toContain("4 successes vs difficulty 3");
  });
  it("failure with a formation label shows the failure banner; success appends the formation", () => {
    const fail = buildMassCombatActionHtml({
      unitName: "Legion", actionLabel: "Change Formation", success: false, outcome: "failed", summary: "1 successes vs difficulty 3",
    });
    expect(fail).toContain("ex2e-card__banner--failure");
    const ok = buildMassCombatActionHtml({
      unitName: "Legion", actionLabel: "Change Formation", success: true, outcome: "Formation Changed",
      summary: "4 successes vs difficulty 3", formationLabel: "Phalanx",
    });
    expect(ok).toContain("4 successes vs difficulty 3 → Phalanx");
  });
  it("escapes the unit name", () => {
    expect(buildMassCombatActionHtml({ unitName: "<b>L</b>", actionLabel: "Guard" })).not.toContain("<b>L</b>");
  });
});

describe("buildAreaResistHtml", () => {
  it("passed: success banner and the localized line", () => {
    const html = buildAreaResistHtml({ targetName: "Bo", successes: 3, difficulty: 2, passed: true }, en);
    expect(html).toContain("ex2e-card ex2e-card--combat");
    expect(html).toContain("ex2e-card__banner--success");
    expect(html).toContain("Bo");
    expect(html).toContain("3 successes vs Resist (difficulty 2)");
    expect(html).toContain(en.localize("EX2E.AreaResistPassed"));
  });
  it("failed: failure banner", () => {
    const html = buildAreaResistHtml({ targetName: "Bo", successes: 0, difficulty: 2, passed: false }, en);
    expect(html).toContain("ex2e-card__banner--failure");
    expect(html).toContain(en.localize("EX2E.AreaResistFailed"));
  });
  it("does not use the old generic class", () => {
    expect(buildAreaResistHtml({ targetName: "Bo", successes: 1, difficulty: 1, passed: true }, en))
      .not.toContain("ex2e-roll-card");
  });
});
