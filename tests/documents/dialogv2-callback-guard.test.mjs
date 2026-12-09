// A DialogV2 button callback gets (event, button, dialog) where `dialog` is the DialogV2 app, not its element.
// `dialog.querySelector(...)` throws there, so the modal never closes. Use `dialog.element.querySelector(...)`
// or `button.form.elements`.
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith(".mjs")) out.push(p);
  }
  return out;
}

describe("DialogV2 callbacks", () => {
  it("never call querySelector on the dialog app itself", () => {
    const bad = walk("module")
      .filter(f => /\bdialog\.querySelector\(/.test(readFileSync(f, "utf8")));
    expect(bad).toEqual([]);
  });
});
