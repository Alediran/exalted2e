import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { EX2E } from "../../module/config.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = rel => fs.readFileSync(path.join(ROOT, rel), "utf8");
const CHAR = "templates/actor/character";

describe("Splat tab removal", () => {
  it("the tab template and its sheet wiring are gone", () => {
    expect(fs.existsSync(path.join(ROOT, CHAR, "tab-splat.hbs"))).toBe(false);
    const sheet = read("module/sheets/actor/character-sheet.mjs");
    expect(sheet).not.toMatch(/tabSplat|tab-splat|showSplatTab/);
  });

  it("no splatBehaviors row carries showSplatTab", () => {
    for (const [type, beh] of Object.entries(EX2E.splatBehaviors)) {
      expect(beh, type).not.toHaveProperty("showSplatTab");
    }
  });

  it("removed lang keys are gone from both languages, kept keys remain", () => {
    for (const f of ["lang/en.json", "lang/es.json"]) {
      const keys = JSON.parse(read(f)).EX2E;
      for (const k of ["TabSplat", "SplatWhispers", "SplatTell", "SplatTellPlaceholder", "SplatPatronPlaceholder", "SplatClarityPermanent"]) {
        expect(keys, `${f} ${k}`).not.toHaveProperty(k);
      }
      for (const k of ["SplatFavoredYozi", "SplatPatron", "SplatPatronNone", "SplatLunarTell", "ClarityPermanent", "BackgroundTypeWhispers"]) {
        expect(keys, `${f} ${k}`).toHaveProperty(k);
      }
    }
  });
});

describe("Relocated splat fields", () => {
  const header    = read(`${CHAR}/header.hbs`);
  const biography = read(`${CHAR}/tab-biography.hbs`);
  const inventory = read(`${CHAR}/tab-inventory.hbs`);
  const main      = read(`${CHAR}/tab-main.hbs`);

  it("Infernal Favored Yozi sits in the header identity row, after Caste", () => {
    const identity = header.slice(header.indexOf('class="identity-row"'), header.indexOf('class="essence-row"'));
    expect(identity).toContain('name="system.splat.infernal.favoredYozi"');
    expect(identity.indexOf('name="system.caste"')).toBeLessThan(identity.indexOf("favoredYozi"));
  });

  it("Lunar Tell (with hide toggle) sits in the header after the mote pools, not on Biography", () => {
    const tellAt = header.indexOf('name="system.splat.lunar.tell"');
    expect(tellAt).toBeGreaterThan(header.indexOf("mote-pool-committed"));
    expect(header).toContain('data-action="toggleTellHidden"');
    expect(biography).not.toContain("system.splat.lunar.tell");
  });

  it("Infernal Patron is shown read-only on Biography", () => {
    expect(biography).toContain("system.splat.infernal.patron");
    expect(biography).not.toMatch(/name="system\.splat\.infernal\.patron"/);
  });

  it("Heartsblood library is included on the Inventory tab for Lunars", () => {
    expect(inventory).toMatch(/eq system\.exaltType "lunar"[\s\S]*_lunar-heartsblood\.hbs/);
  });

  it("Alchemical permanent Clarity floors the Clarity box track", () => {
    expect(main).toMatch(/boxRating name="system\.limit"[\s\S]*?floor=system\.splat\.alchemical\.clarity\.permanent/);
    expect(main).not.toContain("clarity-permanent-row");
  });
});
