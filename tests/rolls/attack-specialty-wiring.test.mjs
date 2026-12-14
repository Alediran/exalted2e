import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const read = p => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

describe("attack Specialty wiring (source text)", () => {
  const roll = read("module/rolls/exalted-roll.mjs");

  it("rollAttack derives the ability from modeAbilityKey and offers specialties", () => {
    expect(roll).toMatch(/modeAbilityKey\(mode, \{ abilities: sys\.abilities \}\)/);
    expect(roll).toMatch(/specialties:\s*specialtiesForMode\(actor, mode, \{ instant: isInstantCharmAttack, isAreaAttack \}\)/);
    expect(roll).toMatch(/basePool:\s*pool,/);
  });

  it("adds the specialty value to the attack roll pool and passes it on", () => {
    expect(roll).toMatch(/const specBonus = dialogResult\.specialty\?\.value \?\? 0;/);
    expect(roll).toMatch(/pool:\s*pool \+ specBonus \+ firstExcDice/);
    expect(roll).toMatch(/specialty:\s*dialogResult\.specialty \?\? null,/);
  });

  it("dialog template shows chips only when specialties exist", () => {
    const tpl = read("templates/dialog/attack-dialog.hbs");
    expect(tpl).toMatch(/\{\{#if specialties\.length\}\}[\s\S]*name="specialty"[\s\S]*roll-specialty-chips[\s\S]*ex2e-chip/);
  });

  it("attack card shows the specialty note", () => {
    const tpl = read("templates/chat/attack-result.hbs");
    expect(tpl).toMatch(/\{\{#if specialty\}\}<span>\+\{\{specialty\.value\}\} \{\{specialty\.name\}\}<\/span>\{\{\/if\}\}/);
  });
});
