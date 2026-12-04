// The crafting screens use the short "Rating" label; the item sheets keep the full one.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = rel => fs.readFileSync(path.join(ROOT, rel), "utf8");
const lang = file => JSON.parse(read(file));

describe("EX2E.ArtifactRatingShort", () => {
  it("exists in both languages and differs from the full label", () => {
    for (const file of ["lang/en.json", "lang/es.json"]) {
      const l = lang(file);
      expect(l["EX2E.ArtifactRatingShort"] ?? l.EX2E?.ArtifactRatingShort, file).toBeTruthy();
      const full = l["EX2E.ArtifactRating"] ?? l.EX2E?.ArtifactRating;
      const shortLabel = l["EX2E.ArtifactRatingShort"] ?? l.EX2E?.ArtifactRatingShort;
      expect(shortLabel, file).not.toBe(full);
    }
  });
  it("has the agreed texts", () => {
    const en = lang("lang/en.json");
    const es = lang("lang/es.json");
    expect(en["EX2E.ArtifactRatingShort"] ?? en.EX2E?.ArtifactRatingShort).toBe("Rating");
    expect(es["EX2E.ArtifactRatingShort"] ?? es.EX2E?.ArtifactRatingShort).toBe("Valoración");
  });
});

describe("crafting screens use the short label", () => {
  for (const rel of ["templates/actor/character/tab-crafting.hbs", "templates/dialog/artifact-crafting-dialog.hbs"]) {
    it(`${rel} uses ArtifactRatingShort and not ArtifactRating`, () => {
      const src = read(rel);
      expect(src).toContain('EX2E.ArtifactRatingShort');
      expect(src).not.toMatch(/EX2E\.ArtifactRating["'}]/);
    });
  }
  it("the New artifact project dialog in character-sheet.mjs uses ArtifactRatingShort", () => {
    const src = read("module/sheets/actor/character-sheet.mjs");
    expect(src).toContain('localize("EX2E.ArtifactRatingShort")');
    expect(src).not.toContain('localize("EX2E.ArtifactRating")');
  });
});

describe("item sheets keep the full label", () => {
  for (const rel of ["templates/item/armor/body.hbs", "templates/item/generic/body.hbs", "templates/item/weapon/tab-artifact.hbs"]) {
    it(`${rel} still uses ArtifactRating`, () => {
      const src = read(rel);
      expect(src).toMatch(/EX2E\.ArtifactRating["'}]/);
      expect(src).not.toContain("ArtifactRatingShort");
    });
  }
});
