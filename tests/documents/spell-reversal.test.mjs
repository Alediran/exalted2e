// tests/documents/spell-reversal.test.mjs
import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { reverseSpellCast } from "../../module/documents/spell-reversal.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = rel => fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");

const actor = (over = {}) => ({
  system: { willpower: { value: 2, max: 5 } },
  effects: [],
  recoverMotes: vi.fn().mockResolvedValue(),
  update: vi.fn().mockResolvedValue(),
  ...over,
});

describe("reverseSpellCast", () => {
  it("refunds each pool that paid, to the pool it came from", async () => {
    const a = actor();
    await reverseSpellCast({ motesFromPrimary: 6, motesFromSecondary: 2, primaryPool: "peripheral", secondaryPool: "personal" }, a);
    expect(a.recoverMotes).toHaveBeenCalledWith(6, "peripheral");
    expect(a.recoverMotes).toHaveBeenCalledWith(2, "personal");
  });
  it("skips a pool that paid nothing and defaults the pool names", async () => {
    const a = actor();
    await reverseSpellCast({ motesFromPrimary: 3 }, a);
    expect(a.recoverMotes).toHaveBeenCalledTimes(1);
    expect(a.recoverMotes).toHaveBeenCalledWith(3, "peripheral");
  });
  it("restores willpower but never above the max", async () => {
    const a = actor();
    await reverseSpellCast({ wpCommitted: 2 }, a);
    expect(a.update).toHaveBeenCalledWith({ "system.willpower.value": 4 });
    const b = actor({ system: { willpower: { value: 4, max: 5 } } });
    await reverseSpellCast({ wpCommitted: 3 }, b);
    expect(b.update).toHaveBeenCalledWith({ "system.willpower.value": 5 });
  });
  it("touches nothing when the cast was free", async () => {
    const a = actor();
    await reverseSpellCast({}, a);
    expect(a.recoverMotes).not.toHaveBeenCalled();
    expect(a.update).not.toHaveBeenCalled();
  });
  it("deletes only the effects tagged with the source id", async () => {
    const mine = { flags: { exalted2e: { spellCastSource: "m1" } }, delete: vi.fn().mockResolvedValue() };
    const other = { flags: { exalted2e: { spellCastSource: "m2" } }, delete: vi.fn().mockResolvedValue() };
    const a = actor({ effects: [mine, other] });
    await reverseSpellCast({}, a, { sourceId: "m1" });
    expect(mine.delete).toHaveBeenCalled();
    expect(other.delete).not.toHaveBeenCalled();
  });
  it("deletes no effects when there is no source id", async () => {
    const e = { flags: { exalted2e: { spellCastSource: undefined } }, delete: vi.fn() };
    await reverseSpellCast({}, actor({ effects: [e] }));
    expect(e.delete).not.toHaveBeenCalled();
  });
});

describe("spell Reverse button wiring", () => {
  it("the chat button uses reverseSpellCast and no longer holds the refund code", () => {
    const src = read("module/hooks/chat-cards.mjs");
    expect(src).toContain("reverseSpellCast(");
    const start = src.indexOf("// ── Reverse spell cast");
    const end = src.indexOf("// ── Limit Break choice buttons");
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    const block = src.slice(start, end);
    expect(block).not.toContain("recoverMotes");
    expect(block).toContain("sourceId: message.id");
  });
});
