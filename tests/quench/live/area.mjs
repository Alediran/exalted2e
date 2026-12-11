// tests/quench/live/area.mjs
// Ephemeral area attacks: attack toast, one resist prompt per target, a result toast, an Apply prompt per failed
// target with a damage Undo, and a GM-only prompt to remove the template Region. No chat card.
// Not covered: the full ExaltedRoll.rollAttack area branch. It needs a placed template (placeAreaTemplate is an
// interactive canvas step), so these tests call the flow start (startEphemeralAreaAttack) with the snapshot
// rollAttack builds, and click the real modal buttons. The legacy card itself (rollAttack with the setting off)
// is posted by rollAttack and is not driven here; the setting-off test only checks that the start returns false.
import { assertTestWorld }                from "../_helpers/world.mjs";
import { sweep, cleanupOnAfter } from "../_helpers/cleanup.mjs";
import { createTempCharacter }            from "../_helpers/actors.mjs";
import { waitFor }                        from "../_helpers/wait.mjs";
import { stubRollSuccesses }              from "../_helpers/rolls.mjs";

const live = () => game.exalted2e.live;
const closeLog = () => foundry.applications.instances.get("ex2e-live-log")?.close();
const logEntries = type => live().log.entries().filter(e => e.type === type);
const messageIds = () => new Set(game.messages.contents.map(m => m.id));
const newMessages = before => game.messages.contents.filter(m => !before.has(m.id));
const promptButton = choice => document.querySelector(`.ex2e-live-prompt [data-choice='${choice}']`);
const noPrompt = () => document.querySelectorAll(".ex2e-live-prompt").length === 0;
const attackCards = before => newMessages(before).filter(m => m.flags?.exalted2e?.attack);
const healthOf = actor => JSON.stringify(actor._source.system.health);

async function withSetting(value, fn) {
  const prev = game.settings.get("exalted2e", "ephemeralUi");
  await game.settings.set("exalted2e", "ephemeralUi", value);
  try { return await fn(); }
  finally {
    await closeLog();
    await game.settings.set("exalted2e", "ephemeralUi", prev);
  }
}

/** Click a prompt choice until that button is gone: a click before the modal bound its handlers can be lost. */
async function answer(choice) {
  await waitFor(() => !!promptButton(choice));
  for (let i = 0; i < 4; i++) {
    promptButton(choice)?.click();
    try { await waitFor(() => !promptButton(choice), { timeoutMs: 2500, intervalMs: 100 }); return; }
    catch { /* click lost: try again */ }
  }
  throw new Error(`answer: the "${choice}" prompt never closed`);
}

/** The snapshot rollAttack builds for an area attack (same fields as the card flag). */
function areaSnapshot(attacker, targets, extra = {}) {
  return {
    actorId: attacker.id, actorName: attacker.name, weaponName: "Quench Burst",
    dice: [], pool: 6, rawDamage: 6, damageType: "lethal", stunt: 0, moteCost: 0,
    isAreaAttack: true, regionId: null, areaShape: "circle",
    areaTargets: targets.map(t => ({ id: t.id, name: t.name })),
    areaResist: { pool: "stamina+resistance", difficulty: 1, effect: "avoid" },
    attackCharms: [],
    ...extra,
  };
}

async function setup(n = 2) {
  const attacker = await createTempCharacter({ name: "LiveAreaAtk" });
  const targets = [];
  for (let i = 1; i <= n; i++) targets.push(await createTempCharacter({ name: `LiveAreaTgt${i}` }));
  return { attacker, targets };
}

export function registerLiveArea(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Live area attacks", () => {
    before(assertTestWorld);
    afterEach(async () => {
      live().resetForTests?.();
      await closeLog();
      await waitFor(noPrompt).catch(() => {});
      await sweep();
    });

    // Fails if: the setting-on path posts an attack card, the attack toast is not logged, or a target is not asked to resist.
    it("[LIVE-AREA-01] setting on: attack toast, a resist prompt per target, result toast, and no attack card", async function () {
      const { attacker, targets } = await setup(2);
      await withSetting(true, async () => {
        const before = messageIds();
        const { startEphemeralAreaAttack } = await import("../../../module/live/area-start.mjs");
        const { restore } = stubRollSuccesses([5, 0]);
        try {
          const started = await startEphemeralAreaAttack({ actor: attacker, attack: areaSnapshot(attacker, targets) });
          assert.isTrue(started, "the flow started");
          await waitFor(() => logEntries("area.attack").length === 1);
          await waitFor(() => logEntries("area.resist").length === 2);
          assert.equal(logEntries("area.resist").length, 2, "one resist prompt per target");
          // Both targets show a "roll" button. answer() clicks until no "roll" button is left, so it answers both.
          await answer("roll");
          await waitFor(() => logEntries("area.result").length === 1);
          const lines = logEntries("area.result")[0].lines;
          assert.equal(lines.length, 2, "one line per target");
          // One target resisted (5 successes), one did not (0).
          const line = (key, name, successes) => game.i18n.format(key, { target: name, successes });
          assert.equal(lines.filter(l => targets.some(t => l === line("EX2E.LiveAreaLinePassed", t.name, 5))).length, 1, "one target resisted");
          assert.equal(lines.filter(l => targets.some(t => l === line("EX2E.LiveAreaLineFailed", t.name, 0))).length, 1, "one target did not");
          await answer("skip");
          await waitFor(() => live().flows.size === 0);
        } finally { restore(); }
        assert.equal(attackCards(before).length, 0, "no attack card");
      });
    });

    // Fails if: Apply stops writing through applyDamage, only failed targets are not asked, the damage toast has no
    // Undo, or Undo does not restore the health that was there before.
    it("[LIVE-AREA-02] Apply changes the failed target's health and Undo restores it", async function () {
      const { attacker, targets } = await setup(2);
      await withSetting(true, async () => {
        const { startEphemeralAreaAttack } = await import("../../../module/live/area-start.mjs");
        const healthBefore = Object.fromEntries(targets.map(t => [t.id, healthOf(t)]));
        const { restore } = stubRollSuccesses([5, 0]);
        try {
          await startEphemeralAreaAttack({ actor: attacker, attack: areaSnapshot(attacker, targets) });
          await waitFor(() => logEntries("area.resist").length === 2);
          // Both targets show a "roll" button. answer() clicks until no "roll" button is left, so it answers both.
          await answer("roll");
          await waitFor(() => logEntries("area.apply").length === 1);
          assert.equal(logEntries("area.apply").length, 1, "only the failed target is asked to take damage");
          await answer("apply");
          await waitFor(() => logEntries("area.damage").length === 1);
        } finally { restore(); }
        const entry = logEntries("area.damage")[0];
        assert.equal(entry.undo?.kind, "damage", "the damage toast carries a damage undo");
        const hit = targets.find(t => t.id === entry.undo.targetId);
        const spared = targets.find(t => t.id !== entry.undo.targetId);
        await waitFor(() => healthOf(hit) !== healthBefore[hit.id]);
        assert.notEqual(healthOf(hit), healthBefore[hit.id], "the failed target lost health");
        assert.equal(healthOf(spared), healthBefore[spared.id], "the resisting target is untouched");
        assert.isTrue(await live().undo({ id: entry.id, title: entry.title, undo: entry.undo }), "undo ran");
        await waitFor(() => healthOf(hit) === healthBefore[hit.id]);
        assert.equal(healthOf(hit), healthBefore[hit.id], "Undo restored the health");
        await waitFor(() => live().flows.size === 0);
      });
    });

    // Fails if: the GM template prompt is not asked at the end, Remove does not delete the Region, or Keep does.
    it("[LIVE-AREA-03] the GM prompt removes the template Region", async function () {
      if (!canvas.scene) this.skip();
      const { attacker, targets } = await setup(1);
      const [region] = await canvas.scene.createEmbeddedDocuments("Region", [
        { name: "Quench Area", shapes: [{ type: "rectangle", x: 0, y: 0, width: 100, height: 100 }] },
      ]);
      cleanupOnAfter(async () => { if (canvas.scene?.regions.get(region.id)) await region.delete(); });
      await withSetting(true, async () => {
        const { startEphemeralAreaAttack } = await import("../../../module/live/area-start.mjs");
        const { restore } = stubRollSuccesses([5]);
        try {
          await startEphemeralAreaAttack({ actor: attacker, attack: areaSnapshot(attacker, targets, { regionId: region.id }) });
          await answer("roll");
          await answer("remove");
          await waitFor(() => live().flows.size === 0);
        } finally { restore(); }
        assert.notOk(canvas.scene.regions.get(region.id), "the Region was deleted");
      });
    });

    // Fails if: Keep removes the Region, or the flow stays open after Keep.
    it("[LIVE-AREA-04] Keep leaves the template Region in place", async function () {
      if (!canvas.scene) this.skip();
      const { attacker, targets } = await setup(1);
      const [region] = await canvas.scene.createEmbeddedDocuments("Region", [
        { name: "Quench Area", shapes: [{ type: "rectangle", x: 0, y: 0, width: 100, height: 100 }] },
      ]);
      cleanupOnAfter(async () => { if (canvas.scene?.regions.get(region.id)) await region.delete(); });
      await withSetting(true, async () => {
        const { startEphemeralAreaAttack } = await import("../../../module/live/area-start.mjs");
        const { restore } = stubRollSuccesses([5]);
        try {
          await startEphemeralAreaAttack({ actor: attacker, attack: areaSnapshot(attacker, targets, { regionId: region.id }) });
          await answer("roll");
          await answer("keep");
          await waitFor(() => live().flows.size === 0);
        } finally { restore(); }
        assert.ok(canvas.scene.regions.get(region.id), "the Region is still there");
      });
    });

    // Fails if: the setting-off path starts a flow, opens a prompt or logs anything (the card would then be lost).
    it("[LIVE-AREA-05] setting off: the start returns false (the card posts) and nothing opens", async function () {
      const { attacker, targets } = await setup(2);
      await withSetting(false, async () => {
        const { startEphemeralAreaAttack } = await import("../../../module/live/area-start.mjs");
        const started = await startEphemeralAreaAttack({ actor: attacker, attack: areaSnapshot(attacker, targets) });
        assert.isFalse(started, "the caller must post the card");
        assert.notOk(promptButton("roll"), "no prompt");
        assert.equal(logEntries("area.attack").length, 0, "nothing logged");
        assert.equal(live().flows.size, 0, "no flow");
      });
    });

    // Fails if: an area attack with no targets starts a flow instead of falling back to the card.
    it("[LIVE-AREA-06] setting on but no targets: the start returns false and nothing opens", async function () {
      const { attacker } = await setup(0);
      await withSetting(true, async () => {
        const { startEphemeralAreaAttack } = await import("../../../module/live/area-start.mjs");
        const started = await startEphemeralAreaAttack({ actor: attacker, attack: areaSnapshot(attacker, []) });
        assert.isFalse(started, "no targets falls back to the card");
        assert.equal(logEntries("area.attack").length, 0, "nothing logged");
        assert.equal(live().flows.size, 0, "no flow");
      });
    });
  });
}
