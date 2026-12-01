// tests/quench/cleanup.test.mjs
// isLive() decides whether sweep() may delete a registered document.
import { describe, it, expect, vi } from "vitest";
import { isLive, register, sweep } from "./_helpers/cleanup.mjs";

const col = (...ids) => ({ has: id => ids.includes(id) });

describe("isLive", () => {
  it("is true while the document is in its collection", () => {
    expect(isLive({ id: "a", collection: col("a") })).toBe(true);
  });
  it("is false once the document left its collection", () => {
    expect(isLive({ id: "a", collection: col("b") })).toBe(false);
  });
  it("is false when a parent is gone, even if the child still lists itself", () => {
    const parent = { id: "p", collection: col() };
    expect(isLive({ id: "c", collection: col("c"), parent })).toBe(false);
  });
  it("is true for an embedded document whose parent is still live", () => {
    const parent = { id: "p", collection: col("p") };
    expect(isLive({ id: "c", collection: col("c"), parent })).toBe(true);
  });
  it("skips the check for synthetic token actors", () => {
    expect(isLive({ id: "t", isToken: true, collection: col() })).toBe(true);
  });
  it("is true for a document with no collection information", () => {
    expect(isLive({ id: "x" })).toBe(true);
  });
});

describe("sweep", () => {
  it("deletes live documents and skips documents that are already gone", async () => {
    const live = { id: "a", collection: col("a"), delete: vi.fn(async () => {}) };
    const gone = { id: "b", collection: col(), delete: vi.fn(async () => {}) };
    register(live);
    register(gone);
    await sweep();
    expect(live.delete).toHaveBeenCalledTimes(1);
    expect(gone.delete).not.toHaveBeenCalled();
  });
});
