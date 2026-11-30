import { describe, it, expect } from "vitest";
import { EX2E } from "../../module/config.mjs";
import {
  NOTICE_KINDS, buildNoticeSpec, buildNoticeCardHtml, noticeMessageData,
} from "../../module/helpers/notice-cards.mjs";
import { makeI18n } from "./_lang.mjs";

const en = makeI18n("en");

// One params object that fills every placeholder of every kind.
const PARAMS = {
  actor: "Ana", target: "Bo", name: "Cy", spell: "Fireball", power: "Halo", charm: "Wall",
  identity: "Magistrate", college: "Journeys", status: "Stunned", hazard: "Lava",
  hits: 2, traumaType: "lethal", xp: 3, note: "great game", names: "Ana, Bo", wp: 1,
};

describe("NOTICE_KINDS registry", () => {
  it("defines the 25 kinds from the Phase 3 inventory", () => {
    expect(Object.keys(NOTICE_KINDS).sort()).toEqual([
      "aimBanked", "animaPowerActivated", "animaPowerAutoActivated", "animaPowerDeactivated",
      "blasphemyNoCelestials", "blasphemySensed", "blasphemyUnaware", "circleRestComplete",
      "circleXpAwarded", "gremlinConverted", "hazardDamage", "hazardImmune", "hazardResisted",
      "illusionDisbelieved", "illusionHolds", "patternBite", "resistanceSpentWP",
      "resplendentDon", "resplendentEnded", "resplendentShuck", "shapingInterrupted",
      "shapingInterruptedBy", "statusResistAutoFail", "trainingCompleted", "trainingStarted",
    ]);
  });

  for (const lang of ["en", "es"]) {
    it(`every kind resolves to real ${lang} text with no key or placeholder left over`, () => {
      const i18n = makeI18n(lang);
      for (const [kind, def] of Object.entries(NOTICE_KINDS)) {
        const spec = buildNoticeSpec(kind, PARAMS, i18n);
        expect(spec, kind).not.toBeNull();
        expect(Object.hasOwn(EX2E.chatCardFamilies, def.family), `${kind} family`).toBe(true);
        expect(def.icon, `${kind} icon`).toMatch(/^fa-solid fa-[a-z0-9-]+$/);
        expect(i18n.has(def.titleKey), `${kind} title key ${def.titleKey}`).toBe(true);
        if (def.banner) expect(i18n.has(def.banner.textKey), `${kind} banner key`).toBe(true);
        expect(spec.title, kind).not.toMatch(/^EX2E\./);
        expect(spec.subtitle, kind).not.toMatch(/EX2E\.|\{\w+\}/);
        expect(spec.subtitle.length, kind).toBeGreaterThan(3);
      }
    });
  }
});

describe("buildNoticeSpec", () => {
  it("aimBanked: notice family, title key, formatted sentence", () => {
    const spec = buildNoticeSpec("aimBanked", { actor: "Ana", target: "Bo" }, en);
    expect(spec.family).toBe("notice");
    expect(spec.title).toBe(en.localize("EX2E.NoticeAim"));
    expect(spec.subtitle).toBe("Ana has fully banked their aim on Bo.");
    expect(spec.gm).toBeUndefined();
    expect(spec.banner).toBeUndefined();
  });
  it("throws on an unknown kind", () => {
    expect(() => buildNoticeSpec("nope", {}, en)).toThrow(/unknown notice kind/);
  });
  it("gm kinds set the GM badge", () => {
    for (const kind of ["patternBite", "gremlinConverted", "resistanceSpentWP",
      "blasphemyNoCelestials", "blasphemySensed", "blasphemyUnaware"]) {
      expect(buildNoticeSpec(kind, PARAMS, en).gm, kind).toBe(true);
    }
  });
  it("illusion kinds carry a success / failure banner", () => {
    expect(buildNoticeSpec("illusionDisbelieved", { charm: "Wall" }, en).banner)
      .toEqual({ state: "success", text: en.localize("EX2E.NoticeIllusionDisbelieved") });
    expect(buildNoticeSpec("illusionHolds", {}, en).banner)
      .toEqual({ state: "failure", text: en.localize("EX2E.NoticeIllusionHolds") });
  });
  it("blasphemy sensing kinds carry a success / failure banner", () => {
    expect(buildNoticeSpec("blasphemySensed", { name: "Cy" }, en).banner.state).toBe("success");
    expect(buildNoticeSpec("blasphemyUnaware", { name: "Cy" }, en).banner.state).toBe("failure");
  });
  it("shapingInterruptedBy names the interrupter", () => {
    const spec = buildNoticeSpec("shapingInterruptedBy", { name: "Emerald Knight", spell: "Fireball" }, en);
    expect(spec.subtitle).toContain("Emerald Knight");
    expect(spec.subtitle).toContain("Fireball");
  });
  it("hazardImmune and hazardResisted keep the old sentence shape", () => {
    expect(buildNoticeSpec("hazardImmune", { actor: "Ana", hazard: "Lava" }, en).subtitle)
      .toBe("Ana is immune to Lava.");
    expect(buildNoticeSpec("hazardResisted", { actor: "Ana", hazard: "Lava" }, en).subtitle)
      .toBe("Ana resists the hazard (Lava).");
  });
  it("hazardDamage uses hazardDamageMessage and returns null for 0 hits", () => {
    expect(buildNoticeSpec("hazardDamage", { actor: "Ana", hits: 2, traumaType: "lethal", hazard: "Lava" }, en).subtitle)
      .toContain("Ana takes 2");
    expect(buildNoticeSpec("hazardDamage", { actor: "Ana", hits: 0, traumaType: "lethal", hazard: "Lava" }, en)).toBeNull();
  });
  it("circleXpAwarded adds the note in brackets and the names after a dot", () => {
    const withAll = buildNoticeSpec("circleXpAwarded", { xp: 3, note: "great game", names: "Ana, Bo" }, en);
    expect(withAll.subtitle).toBe("Awarded 3 XP (great game) · Ana, Bo");
    const bare = buildNoticeSpec("circleXpAwarded", { xp: 1, note: "", names: "" }, en);
    expect(bare.subtitle).toBe("Awarded 1 XP");
  });
});

describe("buildNoticeCardHtml", () => {
  it("returns a notice card shell for a normal kind", () => {
    const html = buildNoticeCardHtml("trainingStarted", { actor: "Ana", charm: "Wall" }, en);
    expect(html).toContain("ex2e-card ex2e-card--notice");
    expect(html).toContain("Ana has begun training Wall.");
  });
  it("escapes names once (no raw HTML, no double escaping)", () => {
    const html = buildNoticeCardHtml("hazardImmune", { actor: "<b>A&B</b>", hazard: "Lava" }, en);
    expect(html).not.toContain("<b>");
    expect(html).toContain("&lt;b&gt;A&amp;B&lt;/b&gt;");
    expect(html).not.toContain("&amp;amp;");
  });
  it("renders the GM badge and the banner when the kind has them", () => {
    const html = buildNoticeCardHtml("blasphemySensed", { name: "Cy" }, en);
    expect(html).toContain("ex2e-card--gm");
    expect(html).toContain("ex2e-card__gm");
    expect(html).toContain("ex2e-card__banner--success");
  });
  it("returns null when the kind has nothing to say", () => {
    expect(buildNoticeCardHtml("hazardDamage", { actor: "A", hits: 0, traumaType: "lethal", hazard: "H" }, en)).toBeNull();
  });
});

describe("noticeMessageData", () => {
  it("returns only the content when no options are given", () => {
    const data = noticeMessageData("circleRestComplete", {}, en);
    expect(Object.keys(data)).toEqual(["content"]);
  });
  it("passes speaker, whisper, style and flags through, and drops the missing ones", () => {
    const data = noticeMessageData("resistanceSpentWP", { name: "Ana", wp: 2, charm: "Wall" }, en, {
      speaker: { actor: "a1" }, whisper: ["u1"], style: 5, flags: { exalted2e: { x: 1 } },
    });
    expect(data.speaker).toEqual({ actor: "a1" });
    expect(data.whisper).toEqual(["u1"]);
    expect(data.style).toBe(5);
    expect(data.flags).toEqual({ exalted2e: { x: 1 } });
    const bare = noticeMessageData("circleRestComplete", {}, en, { speaker: undefined, whisper: undefined });
    expect(Object.keys(bare)).toEqual(["content"]);
  });
  it("keeps a style of 0", () => {
    expect(noticeMessageData("circleRestComplete", {}, en, { style: 0 }).style).toBe(0);
  });
  it("returns null when the card is empty", () => {
    expect(noticeMessageData("hazardDamage", { actor: "A", hits: 0, traumaType: "lethal", hazard: "H" }, en)).toBeNull();
  });
});
