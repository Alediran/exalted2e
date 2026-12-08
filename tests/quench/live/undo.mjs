// tests/quench/live/undo.mjs
import { assertTestWorld, getTestScene }       from "../_helpers/world.mjs";
import { sweep, cleanupOnAfter }               from "../_helpers/cleanup.mjs";
import { createTempCharacter }                 from "../_helpers/actors.mjs";
import { createTempWeapon }                    from "../_helpers/weapons.mjs";
import { createTempCharm }                     from "../_helpers/charms.mjs";
import { placeToken }                          from "../_helpers/scenes.mjs";
import { startTempCombat, advanceToActor }     from "../_helpers/combat.mjs";
import { waitFor }                             from "../_helpers/wait.mjs";

const live = () => game.exalted2e.live;
const $$ = sel => [...document.querySelectorAll(sel)];

async function withSetting(value, fn) {
  const prev = game.settings.get("exalted2e", "ephemeralUi");
  await game.settings.set("exalted2e", "ephemeralUi", value);
  try { return await fn(); }
  finally { await game.settings.set("exalted2e", "ephemeralUi", prev); }
}

async function withSettings({ ephemeral, autoApply }, fn) {
  const prevE = game.settings.get("exalted2e", "ephemeralUi");
  const prevA = game.settings.get("exalted2e", "autoApplyDamage");
  await game.settings.set("exalted2e", "ephemeralUi", ephemeral);
  await game.settings.set("exalted2e", "autoApplyDamage", autoApply);
  try { return await fn(); }
  finally {
    live().setAttackReady(true);
    await game.settings.set("exalted2e", "ephemeralUi", prevE);
    await game.settings.set("exalted2e", "autoApplyDamage", prevA);
  }
}

async function readyActor(name) {
  const actor = await createTempCharacter({ name });
  await actor.update({
    "system.essence.value": 5,
    "system.motes.peripheral.value": 30, "system.motes.peripheral.max": 30,
    "system.willpower.value": 5,         "system.willpower.max":         5,
  });
  return actor;
}

const findAttackDialog = () => document.querySelector(".attack-dialog");

async function attackSetup(name) {
  const attacker = await createTempCharacter({ name: `${name}Atk`, str: 5, dex: 5 });
  const defender = await createTempCharacter({ name: `${name}Def`, dex: 1, sta: 1 });
  await attacker.update({ "system.essence.value": 5, "system.abilities.melee.value": 5 });
  await defender.update({ "system.essence.value": 5 });
  const sc = getTestScene();
  await placeToken(attacker, sc, { x: 0, y: 0 });
  await placeToken(defender, sc, { x: 100, y: 0 });
  const weapon = await createTempWeapon(attacker, { accuracy: 5, damage: 20 });
  const combat = await startTempCombat([attacker, defender], { jbStubsByActorId: { [attacker.id]: 5, [defender.id]: 0 } });
  await advanceToActor(combat, attacker);
  cleanupOnAfter(async () => {
    const root = findAttackDialog();
    if (root) root.remove();
  });
  return { attacker, defender, weapon };
}

async function attackThroughDialog(attacker, weapon, defender) {
  const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
  const p = ExaltedRoll.rollAttack(attacker, weapon.id, { modeIndex: 0, explicitTargetActor: defender });
  await waitFor(() => !!findAttackDialog());
  findAttackDialog().querySelector('button[data-action="confirmAttack"]').click();
  return p;
}

/** Click the current prompt button, as a user would (the modal host records the claim that runs the step). */
async function answerCurrent(choice) {
  const btn = await waitFor(() => document.querySelector(`.ex2e-live-prompt [data-choice='${choice}']`));
  btn.click();
}

const logHas = type => live().log.entries().some(e => e.type === type);

export function registerLiveUndo(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Live undo and disconnect", () => {
    before(() => assertTestWorld());
    afterEach(async () => {
      live().resetForTests?.();
      live().setAttackReady(true);
      await waitFor(() => $$(".ex2e-live-prompt").length === 0).catch(() => {});
      await sweep();
    });

    // Fails if: undoing a charm activation does not refund the motes, or the event is not marked undone.
    it("[LIVE-UNDO-01] undoing a charm activation refunds the motes and marks it undone", async function () {
      const actor = await readyActor("LiveUndoCharmer");
      const charm = await createTempCharm(actor, { name: "Quench Undo Charm", cost: { formula: "5m" }, duration: "instant" });
      await withSetting(true, async () => {
        const motesBefore = actor.system.motes.peripheral.value;
        await charm.activateCharm({ skipXpConfirm: true });
        assert.equal(actor.system.motes.peripheral.value, motesBefore - 5, "5 motes spent");
        const entry = live().log.entries().find(e => e.type === "charm.activated");
        assert.ok(entry, "log has the activation");
        assert.equal(entry.undo?.kind, "charm", "the entry carries charm undo data");
        await live().undo({ id: entry.id, title: entry.title, undo: entry.undo });
        await waitFor(() => actor.system.motes.peripheral.value === motesBefore);
        assert.equal(actor.system.motes.peripheral.value, motesBefore, "motes refunded");
        assert.equal(live().undone.isUndone(entry.id), true, "the event is marked undone");
      });
    });

    // Fails if: a second undo of the same event refunds again.
    it("[LIVE-UNDO-02] undoing the same activation twice refunds only once", async function () {
      const actor = await readyActor("LiveUndoTwice");
      const charm = await createTempCharm(actor, { name: "Quench Undo Twice", cost: { formula: "5m" }, duration: "instant" });
      await withSetting(true, async () => {
        const motesBefore = actor.system.motes.peripheral.value;
        await charm.activateCharm({ skipXpConfirm: true });
        const entry = live().log.entries().find(e => e.type === "charm.activated");
        assert.ok(entry?.undo, "log has the activation with undo data");
        const arg = { id: entry.id, title: entry.title, undo: entry.undo };
        await live().undo(arg);
        await live().undo(arg);
        await waitFor(() => actor.system.motes.peripheral.value === motesBefore);
        assert.equal(actor.system.motes.peripheral.value, motesBefore, "refunded once, not above the start");
      });
    });

    // Fails if: the applied-damage event stops carrying undo data, or undo does not restore the target's health.
    it("[LIVE-UNDO-03] undoing an applied attack restores the defender's health", async function () {
      await withSettings({ ephemeral: true, autoApply: true }, async () => {
        live().setAttackReady(true);
        const { attacker, defender, weapon } = await attackSetup("LiveU3");
        const healthBefore = JSON.stringify(defender._source.system.health);

        await attackThroughDialog(attacker, weapon, defender);
        await answerCurrent("hit");
        await waitFor(() => logHas("attack.defense"));
        const defense = live().log.entries().find(e => e.type === "attack.defense");
        if (/Missed/i.test(defense.title)) this.skip();       // a real dice miss (rare); nothing is applied

        await answerCurrent("roll");
        await waitFor(() => logHas("attack.applied"));
        const entry = live().log.entries().find(e => e.type === "attack.applied");
        assert.equal(entry.undo?.kind, "damage", "the applied entry carries damage undo data");
        assert.notEqual(JSON.stringify(defender._source.system.health), healthBefore, "the defender took damage");

        await live().undo({ id: entry.id, title: entry.title, undo: entry.undo });
        await waitFor(() => JSON.stringify(defender._source.system.health) === healthBefore);
        assert.equal(JSON.stringify(defender._source.system.health), healthBefore, "health restored");
      });
    });

    // Fails if: a prompt owned by a user who left stays on screen, or no toast says they left.
    it("[LIVE-UNDO-04] a prompt owned by a user who left closes and a toast says so", async function () {
      await withSetting(true, async () => {
        const flowId = "quench-disc-flow";
        const pending = live().ask({
          family: "attack", type: "attack.declared", audience: [game.user.id], flowId,
          ownerId: "fakeUser0001",
          display: { title: "Ghost prompt", lines: [] },
          prompt: { header: "Header", choices: [{ id: "a", label: "Alpha" }, { id: "b", label: "Beta" }] },
        });
        await waitFor(() => document.querySelector(".ex2e-live-prompt [data-choice='a']"));
        live().handleUserLeft({ id: "fakeUser0001", name: "Ghost" });
        await waitFor(() => $$(".ex2e-live-prompt").length === 0);
        const text = game.i18n.format("EX2E.LiveOwnerLeft", { name: "Ghost" });
        await waitFor(() => $$("#ex2e-live-toasts .ex2e-live-toast").some(t => t.textContent.includes(text)));
        assert.equal(live().modals.current(), null, "no prompt left");
        live().cancelFlow(flowId);
        await pending;
      });
    });
  });
}
