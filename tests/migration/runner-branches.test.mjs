import { describe, it, expect, vi, beforeEach } from "vitest";

const steps = vi.hoisted(() => []);
vi.mock("../../module/migration/migrations.mjs", () => ({ MIGRATIONS: steps }));
vi.mock("../../module/migration/unarmed-weapon.mjs", () => ({ unarmedWeaponData: () => ({ name: "Unarmed" }) }));

import { runMigrations } from "../../module/migration/runner.mjs";

const coll = (arr) => Object.assign([...arr], { get size() { return arr.length; } });
let settings, setSpy, confirm;

function setup({ stored = "0.9.0", current = "1.0.0", actors = [], items = [], scenes = [], packs = [], proceed = true } = {}) {
  settings = { systemMigrationVersion: stored };
  setSpy = vi.fn(async (_s, k, v) => { settings[k] = v; });
  confirm = vi.fn().mockResolvedValue(proceed);
  foundry.applications.api.DialogV2.confirm = confirm;
  globalThis.game = {
    i18n: { localize: k => k, format: (k, d) => `${k}:${d.count}` },
    settings: { get: (_s, k) => settings[k], set: setSpy },
    system: { version: current },
    actors: coll(actors), items: coll(items), scenes: coll(scenes), packs: coll(packs),
  };
  globalThis.ui = { notifications: { info: vi.fn(() => "n"), warn: vi.fn(), error: vi.fn(), remove: vi.fn() } };
}
const mkItem = (id) => ({ id, name: id, update: vi.fn() });
const mkActor = (id, items = []) => ({ id, name: id, items, createEmbeddedDocuments: vi.fn(), updateEmbeddedDocuments: vi.fn() });
const mkPack = (type, docs, locked, pkg = "world", name) => ({
  locked, metadata: { packageType: pkg, type, name: name ?? (type + pkg) },
  configure: vi.fn(), getDocuments: vi.fn().mockResolvedValue(docs),
});

beforeEach(() => {
  steps.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});

describe("runMigrations", () => {
  it("fresh world stamps current version", async () => {
    setup({ stored: "" });
    expect(await runMigrations()).toEqual({ migrated: false, reason: "fresh-world" });
    expect(setSpy).toHaveBeenCalledWith("exalted2e", "systemMigrationVersion", "1.0.0");
  });

  it("up-to-date when nothing pending", async () => {
    setup({ actors: [mkActor("a")] });
    expect(await runMigrations()).toEqual({ migrated: false, reason: "up-to-date" });
    expect(confirm).not.toHaveBeenCalled();
  });

  it("declined confirm aborts without changes", async () => {
    steps.push({ version: "1.0.0", item: vi.fn() });
    setup({ actors: [mkActor("a")], proceed: false });
    expect(await runMigrations()).toEqual({ migrated: false, reason: "declined" });
    expect(setSpy).not.toHaveBeenCalled();
  });

  it("clean sweep migrates every store and bumps version", async () => {
    const itemFn = vi.fn(i => (i.id === "skip" ? null : { "system.x": 1 }));
    const actorFn = vi.fn(a => (a.id === "needsUnarmed" ? { createUnarmed: true } : null));
    steps.push({ version: "1.0.0", item: itemFn, actor: actorFn });
    const a1 = mkActor("needsUnarmed", [mkItem("i1"), mkItem("skip")]);
    const worldItem = mkItem("w1");
    const unlinkedActor = mkActor("tok", [mkItem("ti")]);
    const scenes = [{ tokens: [
      { actorLink: true, actor: mkActor("linked") },
      { actorLink: false, actor: null },
      { actorLink: false, actor: unlinkedActor },
    ] }];
    const packActor = mkActor("pa", [mkItem("pi")]);
    const packItem = mkItem("pitem");
    const lockedActorPack = mkPack("Actor", [packActor], true);
    const itemPack = mkPack("Item", [packItem], false);
    const systemPack = mkPack("Item", [mkItem("sys")], false, "system");
    const cardsPack = mkPack("JournalEntry", [], false);
    setup({ actors: [a1], items: [worldItem], scenes, packs: [lockedActorPack, itemPack, systemPack, cardsPack] });

    const r = await runMigrations();
    expect(r).toEqual({ migrated: true, version: "1.0.0" });
    expect(a1.createEmbeddedDocuments).toHaveBeenCalledWith("Item", [{ name: "Unarmed" }]);
    expect(a1.updateEmbeddedDocuments).toHaveBeenCalledWith("Item", [{ _id: "i1", "system.x": 1 }]);
    expect(worldItem.update).toHaveBeenCalledWith({ "system.x": 1 });
    expect(unlinkedActor.updateEmbeddedDocuments).toHaveBeenCalled();
    expect(packActor.updateEmbeddedDocuments).toHaveBeenCalled();
    expect(packItem.update).toHaveBeenCalled();
    expect(lockedActorPack.configure.mock.calls.map(c => c[0].locked)).toEqual([false, true]);
    expect(itemPack.configure).not.toHaveBeenCalled();
    expect(systemPack.getDocuments).not.toHaveBeenCalled();
    expect(cardsPack.getDocuments).not.toHaveBeenCalled();
    expect(setSpy).toHaveBeenCalledWith("exalted2e", "systemMigrationVersion", "1.0.0");
    expect(ui.notifications.remove).toHaveBeenCalledWith("n");
    expect(ui.notifications.info).toHaveBeenLastCalledWith("EX2E.Migration.Complete");
  });

  it("step without item/actor transforms is a no-op", async () => {
    steps.push({ version: "1.0.0" });
    const a = mkActor("a", [mkItem("i")]);
    const w = mkItem("w");
    setup({ actors: [a], items: [w] });
    expect((await runMigrations()).migrated).toBe(true);
    expect(a.updateEmbeddedDocuments).not.toHaveBeenCalled();
    expect(w.update).not.toHaveBeenCalled();
  });

  it("per-document failures are isolated, recorded, and the version is not bumped", async () => {
    steps.push({
      version: "1.0.0",
      item: i => { if (i.id === "bad") throw new Error("boom"); return null; },
      actor: a => { if (a.id === "badActor") throw new Error("x"); },
    });
    setup({ actors: [mkActor("badActor"), mkActor("ok", [mkItem("bad")])], items: [mkItem("bad")] });
    const r = await runMigrations();
    expect(r.reason).toBe("issues");
    expect(r.migrated).toBe(false);
    expect(r.failures.map(f => f.store).sort()).toEqual(["actor", "actor", "item"]);
    expect(setSpy).not.toHaveBeenCalled();
    expect(ui.notifications.warn).toHaveBeenCalledWith("EX2E.Migration.Issues:3");
  });

  it("pack failure is isolated, relocks the pack, and recorded as a pack failure", async () => {
    steps.push({ version: "1.0.0", item: () => null });
    const pack = mkPack("Item", [], true, "world", "p");
    pack.getDocuments.mockRejectedValue(new Error("nope"));
    setup({ actors: [mkActor("a")], packs: [pack] });
    const r = await runMigrations();
    expect(r.failures).toHaveLength(1);
    expect(r.failures[0]).toMatchObject({ store: "pack", id: "p" });
    expect(pack.configure).toHaveBeenLastCalledWith({ locked: true });
  });

  it("an unexpected error aborts the run with an error notification", async () => {
    steps.push({ version: "1.0.0", item: () => null });
    setup({ actors: [mkActor("a")] });
    Object.defineProperty(game, "scenes", { get() { throw new Error("fatal"); } });
    const r = await runMigrations();
    expect(r.reason).toBe("error");
    expect(r.error.message).toBe("fatal");
    expect(ui.notifications.error).toHaveBeenCalledWith("EX2E.Migration.Failed");
    expect(ui.notifications.remove).toHaveBeenCalled();
    expect(setSpy).not.toHaveBeenCalled();
  });

  it("works when info() returns null", async () => {
    steps.push({ version: "1.0.0" });
    setup({ actors: [mkActor("a")] });
    ui.notifications.info = vi.fn(() => null);
    expect((await runMigrations()).migrated).toBe(true);
    expect(ui.notifications.remove).not.toHaveBeenCalled();
  });
});
