import { describe, it, expect, vi, beforeEach } from "vitest";
import { EX2E } from "../../module/config.mjs";
import {
  resolveCardFamily, buildCardHtml, buildSectionHtml, buildBannerHtml,
  buildActionsHtml, buildNoticeHtml, itemCardFamily, _resetFamilyWarnings,
} from "../../module/helpers/chat-card.mjs";

const FAMILY_KEYS = ["combat", "charm", "sorcery", "social", "anima", "roll", "gm", "notice"];

describe("EX2E.chatCardFamilies", () => {
  it("defines exactly the eight families from the spec", () => {
    expect(Object.keys(EX2E.chatCardFamilies).sort()).toEqual([...FAMILY_KEYS].sort());
  });
  it("each family has a modifier class and a default Font Awesome icon", () => {
    for (const [key, fam] of Object.entries(EX2E.chatCardFamilies)) {
      expect(fam.cssClass, key).toBe(`ex2e-card--${key}`);
      expect(fam.defaultIcon, key).toMatch(/^fa-solid fa-[a-z0-9-]+$/);
    }
  });
});

describe("resolveCardFamily", () => {
  beforeEach(() => _resetFamilyWarnings());

  it("returns the registry entry and key for a known family", () => {
    expect(resolveCardFamily("combat")).toEqual({ key: "combat", ...EX2E.chatCardFamilies.combat });
  });
  it("falls back to roll silently when the family is missing", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(resolveCardFamily(undefined).key).toBe("roll");
    expect(resolveCardFamily("").key).toBe("roll");
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
  it("falls back to roll and warns once per unknown key", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(resolveCardFamily("combatt").key).toBe("roll");
    resolveCardFamily("combatt");
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});

describe("buildSectionHtml", () => {
  it("wraps trusted html with an optional escaped label", () => {
    expect(buildSectionHtml({ label: "Attack <b>", html: "<i>x</i>" }))
      .toBe('<div class="ex2e-card__section"><div class="ex2e-card__label">Attack &lt;b&gt;</div><i>x</i></div>');
  });
  it("omits the label element when there is no label", () => {
    expect(buildSectionHtml({ html: "x" })).toBe('<div class="ex2e-card__section">x</div>');
  });
  it("returns an empty string when there is no content and no label", () => {
    expect(buildSectionHtml({ html: "  " })).toBe("");
  });
});

describe("buildBannerHtml", () => {
  it("renders state, escaped text and detail", () => {
    expect(buildBannerHtml({ state: "success", text: "Hit", detail: "4 vs DV 3" }))
      .toBe('<div class="ex2e-card__banner ex2e-card__banner--success"><span class="ex2e-card__banner-text">Hit</span><span class="ex2e-card__banner-detail">4 vs DV 3</span></div>');
  });
  it("accepts every state and maps unknown states to info", () => {
    for (const s of ["success", "failure", "botch", "warning", "info"]) {
      expect(buildBannerHtml({ state: s, text: "x" })).toContain(`ex2e-card__banner--${s}`);
    }
    expect(buildBannerHtml({ state: "weird", text: "x" })).toContain("ex2e-card__banner--info");
  });
  it("returns an empty string without text", () => {
    expect(buildBannerHtml({ state: "success", text: "" })).toBe("");
  });
});

describe("buildActionsHtml", () => {
  it("renders buttons with variant, hook classes, data attributes, icon and disabled", () => {
    const html = buildActionsHtml([
      { label: "Roll damage", variant: "primary", className: "btn-roll-damage", data: { actorId: "a1", tier: "bonfire" } },
      { label: "Reverse", icon: "fa-solid fa-rotate-left", disabled: true },
    ]);
    expect(html).toBe(
      '<div class="ex2e-card__actions">'
      + '<button type="button" class="ex2e-btn ex2e-btn--primary btn-roll-damage" data-actor-id="a1" data-tier="bonfire">Roll damage</button>'
      + '<button type="button" class="ex2e-btn" disabled><i class="fa-solid fa-rotate-left"></i> Reverse</button>'
      + "</div>");
  });
  it("returns an empty string for no actions", () => {
    expect(buildActionsHtml([])).toBe("");
    expect(buildActionsHtml(undefined)).toBe("");
  });
});

describe("buildCardHtml", () => {
  it("renders the frame, family modifier, extra classes, icon, title and subtitle", () => {
    const html = buildCardHtml({ family: "combat", icon: "fa-solid fa-khanda", title: "Attack", subtitle: "Sole → Mark", cardClass: "ex2e-attack-card" });
    expect(html).toBe(
      '<div class="ex2e-card ex2e-card--combat ex2e-attack-card">'
      + '<div class="ex2e-card__header">'
      + '<span class="ex2e-card__icon"><i class="fa-solid fa-khanda"></i></span>'
      + '<div class="ex2e-card__heading"><div class="ex2e-card__title">Attack</div><div class="ex2e-card__subtitle">Sole → Mark</div></div>'
      + "</div></div>");
  });
  it("uses the family's default icon when none is given, and an image when img is set", () => {
    expect(buildCardHtml({ family: "charm", title: "T" })).toContain('<i class="fa-solid fa-sun"></i>');
    expect(buildCardHtml({ family: "charm", title: "T", img: "icons/a.webp" }))
      .toContain('<span class="ex2e-card__icon"><img src="icons/a.webp" alt=""></span>');
  });
  it("shows the GM badge with its label", () => {
    expect(buildCardHtml({ family: "gm", title: "T", gm: true, gmLabel: "GM" }))
      .toContain('<span class="ex2e-card__gm">GM</span>');
    expect(buildCardHtml({ family: "gm", title: "T" })).not.toContain("ex2e-card__gm");
  });
  it("orders header, sections, banner, body, actions and skips empty parts", () => {
    const html = buildCardHtml({
      family: "roll", title: "T",
      sections: [{ label: "A", html: "a" }, { html: "" }],
      banner: { state: "failure", text: "Miss" },
      body: "<p>b</p>",
      actions: [{ label: "Go" }],
    });
    const at = s => html.indexOf(s);
    expect(at("ex2e-card__header")).toBeLessThan(at("ex2e-card__section"));
    expect(at("ex2e-card__section")).toBeLessThan(at("ex2e-card__banner"));
    expect(at("ex2e-card__banner")).toBeLessThan(at("<p>b</p>"));
    expect(at("<p>b</p>")).toBeLessThan(at("ex2e-card__actions"));
    expect(html.match(/ex2e-card__section"/g)).toHaveLength(1);
  });
  it("escapes every text field", () => {
    const html = buildCardHtml({
      family: "roll", title: '<script>x</script>', subtitle: 'A "B" & C', cardClass: 'x" onclick="y',
      actions: [{ label: "<b>", data: { name: '"q"' } }],
    });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;x&lt;/script&gt;");
    expect(html).toContain("A &quot;B&quot; &amp; C");
    expect(html).not.toContain('onclick="y');
    expect(html).toContain('data-name="&quot;q&quot;"');
    expect(html).toContain("&lt;b&gt;</button>");
  });
  it("omits the subtitle element when there is no subtitle", () => {
    expect(buildCardHtml({ family: "roll", title: "T" })).not.toContain("ex2e-card__subtitle");
  });
});

describe("buildNoticeHtml", () => {
  it("is a header-only notice card", () => {
    const html = buildNoticeHtml({ title: "Shaping interrupted", subtitle: "Quench Spell" });
    expect(html).toContain("ex2e-card--notice");
    expect(html).toContain("ex2e-card__title");
    expect(html).not.toContain("ex2e-card__section");
    expect(html).not.toContain("ex2e-card__actions");
  });
  it("accepts another family", () => {
    expect(buildNoticeHtml({ title: "T", family: "sorcery" })).toContain("ex2e-card--sorcery");
  });
});

describe("itemCardFamily", () => {
  it("maps charms to charm, spells to sorcery, anything else to roll", () => {
    expect(itemCardFamily("charm")).toBe("charm");
    expect(itemCardFamily("spell")).toBe("sorcery");
    expect(itemCardFamily("weapon")).toBe("roll");
    expect(itemCardFamily(undefined)).toBe("roll");
  });
});

describe("hardening", () => {
  beforeEach(() => _resetFamilyWarnings());

  it("resolveCardFamily ignores inherited object keys", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const k of ["constructor", "toString", "__proto__"]) {
      expect(resolveCardFamily(k).key, k).toBe("roll");
    }
    expect(warn).toHaveBeenCalledTimes(3);
    warn.mockRestore();
  });

  it("data attribute names are sanitised", () => {
    const html = buildActionsHtml([{ label: "x", data: { 'a b"=>': "v", hp2Max: 3, "!!!": "gone" } }]);
    expect(html).toContain(' data-ab="v"');
    expect(html).toContain(' data-hp2-max="3"');
    expect(html).not.toContain("gone");
    expect(html.match(/<button[^>]*>/)[0]).not.toMatch(/data-[a-z0-9-]*["> ]=>/);
  });

  it("data values: null/undefined skipped, others stringified", () => {
    const html = buildActionsHtml([{ label: "x", data: { a: null, b: undefined, c: false, d: 0 } }]);
    expect(html).not.toContain("data-a");
    expect(html).not.toContain("data-b");
    expect(html).toContain('data-c="false"');
    expect(html).toContain('data-d="0"');
  });

  it("null sections and actions are ignored", () => {
    const html = buildCardHtml({ family: "roll", title: "T", sections: [null, { html: "x" }], actions: [null] });
    expect(html.match(/ex2e-card__section"/g)).toHaveLength(1);
    expect(html).not.toContain("ex2e-card__actions");
    expect(buildActionsHtml([null])).toBe("");
  });

  it("button tooltip is escaped and placed after the class attribute", () => {
    const html = buildActionsHtml([{ label: "x", tooltip: 'Say "hi"', data: { a: "1" } }]);
    expect(html).toContain('class="ex2e-btn" data-tooltip="Say &quot;hi&quot;" data-a="1"');
  });

  it("escapes quotes in title, icon, img, banner text and section label", () => {
    expect(buildCardHtml({ family: "roll", title: "It's" })).toContain("It&#39;s");
    expect(buildCardHtml({ family: "roll", title: "T", icon: 'a"b' })).toContain('class="a&quot;b"');
    expect(buildCardHtml({ family: "roll", title: "T", img: 'a"b' })).toContain('src="a&quot;b"');
    const html = buildCardHtml({
      family: "roll", title: "T",
      banner: { state: "info", text: '<i>"' },
      sections: [{ label: '<u>"', html: "x" }],
    });
    expect(html).toContain("&lt;i&gt;&quot;");
    expect(html).toContain("&lt;u&gt;&quot;");
  });
});
