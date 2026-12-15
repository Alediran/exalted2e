import { describe, it, expect } from "vitest";
import fs from "node:fs";

const read = p => fs.readFileSync(p, "utf8");
const FIELDS = "_partials/artifact-fields.hbs";
const HEADER = "_partials/artifact-header-checks.hbs";

describe("shared artifact partials", () => {
  it.each([
    "templates/item/weapon/tab-artifact.hbs",
    "templates/item/armor/body.hbs",
    "templates/item/generic/body.hbs"
  ])("%s renders the shared artifact fields", f => {
    expect(read(f)).toContain(FIELDS);
  });
  it.each([
    "templates/item/weapon/header.hbs",
    "templates/item/armor/header.hbs",
    "templates/item/generic/header.hbs"
  ])("%s renders the shared header checkboxes", f => {
    expect(read(f)).toContain(HEADER);
  });
  it("registers both partials", () => {
    const src = read("module/setup/register-handlebars.mjs");
    expect(src).toContain(FIELDS);
    expect(src).toContain(HEADER);
  });
  it("armor and equipment no longer use the old socket markup", () => {
    for (const f of ["templates/item/armor/body.hbs", "templates/item/generic/body.hbs"]) {
      expect(read(f)).not.toMatch(/socket-btn|socket-label|hearthstone-socket-rows/);
    }
  });
  it("socket card styles apply to every item sheet, not only weapons", () => {
    const css = read("styles/_items.css");
    expect(css).toContain(".exalted2e.item .socket-slot");
    expect(css).not.toContain(".exalted2e.item.weapon .socket-slot");
  });
  it("the generic sheet passes config for the socket aspect label", () => {
    expect(read("module/sheets/item/generic-item-sheet.mjs")).toMatch(/config: EX2E/);
  });
});
