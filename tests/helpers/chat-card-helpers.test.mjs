// tests/helpers/chat-card-helpers.test.mjs
import { describe, it, expect, beforeAll } from "vitest";
import { registerHandlebarsHelpers } from "../../module/helpers/handlebars.mjs";

/** Find a helper registered through the Handlebars.registerHelper mock. */
function helper(name) {
  const call = Handlebars.registerHelper.mock.calls.find(([n]) => n === name);
  return call?.[1];
}

describe("chat card Handlebars helpers", () => {
  beforeAll(() => registerHandlebarsHelpers());

  it("registers ex2eCard, ex2eCardSection and ex2eCardBanner", () => {
    for (const n of ["ex2eCard", "ex2eCardSection", "ex2eCardBanner"]) expect(typeof helper(n), n).toBe("function");
  });

  it("ex2eCard wraps the rendered block body in the card shell", () => {
    const out = helper("ex2eCard").call({ x: 1 }, {
      hash: { family: "sorcery", title: "Fireball", subtitle: "Caster", cardClass: "ex2e-spell-cast-card" },
      fn: ctx => `<p>body ${ctx.x}</p>`,
    });
    const html = out.string;
    expect(html.startsWith('<div class="ex2e-card ex2e-card--sorcery ex2e-spell-cast-card">')).toBe(true);
    expect(html).toContain('<div class="ex2e-card__title">Fireball</div>');
    expect(html).toContain("<p>body 1</p>");
  });

  it("ex2eCard localizes the GM badge", () => {
    const html = helper("ex2eCard")({ hash: { family: "gm", title: "T", gm: true }, fn: () => "" }).string;
    expect(html).toContain('<span class="ex2e-card__gm">EX2E.CardGMBadge</span>');
  });

  it("ex2eCardSection renders the block inside a labelled section", () => {
    const html = helper("ex2eCardSection")({ hash: { label: "Cost" }, fn: () => "<b>2m</b>" }).string;
    expect(html).toBe('<div class="ex2e-card__section"><div class="ex2e-card__label">Cost</div><b>2m</b></div>');
  });

  it("ex2eCardBanner renders a banner from the hash", () => {
    const html = helper("ex2eCardBanner")({ hash: { state: "botch", text: "Botch" } }).string;
    expect(html).toContain("ex2e-card__banner--botch");
  });

  it("ex2eCard never takes trusted HTML from hash values", () => {
    const html = helper("ex2eCard")({
      hash: { family: "roll", title: "T", body: "<script>x</script>", sections: [{ html: "<script>y</script>" }] },
      fn: () => "",
    }).string;
    expect(html).not.toContain("<script>");
  });

  it("ex2eCardSection never takes trusted HTML from the hash", () => {
    const html = helper("ex2eCardSection")({ hash: { html: "<script>z</script>" }, fn: () => "ok" }).string;
    expect(html).toContain("ok");
    expect(html).not.toContain("<script>");
  });
});
