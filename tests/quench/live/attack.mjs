// tests/quench/live/attack.mjs
import { assertTestWorld, getTestScene }       from "../_helpers/world.mjs";
import { sweep, cleanupOnAfter }               from "../_helpers/cleanup.mjs";
import { createTempCharacter }                 from "../_helpers/actors.mjs";
import { createTempWeapon }                    from "../_helpers/weapons.mjs";
import { createTempCharm }                     from "../_helpers/charms.mjs";
import { placeToken }                          from "../_helpers/scenes.mjs";
import { startTempCombat, advanceToActor }     from "../_helpers/combat.mjs";
import { waitFor }                             from "../_helpers/wait.mjs";

const live = () => game.exalted2e.live;
// Flip the switch through the facade so the test and the system share one module instance.
const setAttackEphemeralReady = value => live().setAttackReady(value);

async function withSettings({ ephemeral, autoApply }, fn) {
  const prevE = game.settings.get("exalted2e", "ephemeralUi");
  const prevA = game.settings.get("exalted2e", "autoApplyDamage");
  await game.settings.set("exalted2e", "ephemeralUi", ephemeral);
  await game.settings.set("exalted2e", "autoApplyDamage", autoApply);
  try { return await fn(); }
  finally {
    setAttackEphemeralReady(true);
    await game.settings.set("exalted2e", "ephemeralUi", prevE);
    await game.settings.set("exalted2e", "autoApplyDamage", prevA);
  }
}

const findAttackDialog = () => document.querySelector(".attack-dialog");

async function setup(name) {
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

/**
 * Answer the current modal prompt by clicking its button, as a user would. Clicking (not calling
 * answerPrompt directly) is required: the modal host records the claim that runs the step handler.
 */
async function answerCurrent(choice) {
  const btn = await waitFor(() => document.querySelector(`.ex2e-live-prompt [data-choice='${choice}']`));
  btn.click();
}

const logHas = type => live().log.entries().some(e => e.type === type);

export function registerLiveAttack(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Live attack flow", function () {
    before(assertTestWorld);
    afterEach(async () => { live().resetForTests?.(); setAttackEphemeralReady(true); await sweep(); });

    // Fails if: the switch is off but an ephemeral attack still runs, or the card stops being posted.
    it("[LIVE-ATTACK-01] switch off: the setting on still posts the attack card", async function () {
      await withSettings({ ephemeral: true, autoApply: false }, async () => {
        setAttackEphemeralReady(false);
        const { attacker, defender, weapon } = await setup("LiveA1");
        const before = game.messages.size;
        const out = await attackThroughDialog(attacker, weapon, defender);
        assert.ok(out?.flags?.exalted2e?.attack, "a ChatMessage with the attack flag came back");
        assert.ok(game.messages.size > before, "a card was posted");
        assert.equal(live().log.entries().filter(e => e.type === "attack.rolled").length, 0, "no ephemeral flow");
      });
    });

    // Fails if: a defender with a Counterattack charm still sends the attack to the card (Step 9 is ported), or the defense prompt is missing.
    it("[LIVE-ATTACK-02] switch on: a Counterattack defender runs ephemeral with no attack card", async function () {
      await withSettings({ ephemeral: true, autoApply: false }, async () => {
        setAttackEphemeralReady(true);
        const { attacker, defender, weapon } = await setup("LiveA2");
        await createTempCharm(defender, { name: "Quench Counter", keywords: ["Counterattack"], charmType: "reflexive", cost: { formula: "—" } });
        const cardsBefore = new Set(Array.from(game.messages.values()).filter(m => m.flags?.exalted2e?.attack).map(m => m.id));
        const out = await attackThroughDialog(attacker, weapon, defender);
        assert.equal(out?.ephemeral, true, "rollAttack returns the ephemeral handle");
        await waitFor(() => !!document.querySelector(".ex2e-live-prompt [data-choice='dodge']"));
        assert.ok(logHas("attack.rolled"), "the ephemeral flow started");
        const newCards = Array.from(game.messages.values()).filter(m => m.flags?.exalted2e?.attack && !cardsBefore.has(m.id));
        assert.equal(newCards.length, 0, "this attack posted no attack card");
      });
    });

    // Fails if: the chain does not run end to end without a ChatMessage, or stops before the apply step.
    it("[LIVE-ATTACK-03] switch on: take the hit, roll damage, apply with a prompt; no attack card", async function () {
      await withSettings({ ephemeral: true, autoApply: false }, async () => {
        setAttackEphemeralReady(true);
        const { attacker, defender, weapon } = await setup("LiveA3");
        const healthBefore = JSON.stringify(defender.system.health);
        const msgBefore = game.messages.size;
        // Earlier tests leave attack cards in game.messages (sweep does not clear it), so compare ids.
        const cardsBefore = new Set(Array.from(game.messages.values()).filter(m => m.flags?.exalted2e?.attack).map(m => m.id));

        const out = await attackThroughDialog(attacker, weapon, defender);
        assert.equal(out?.ephemeral, true, "rollAttack returns the ephemeral handle");

        await answerCurrent("hit");                           // defense prompt
        await waitFor(() => logHas("attack.defense"));
        const defense = live().log.entries().find(e => e.type === "attack.defense");
        if (/Missed/i.test(defense.title)) this.skip();       // a real dice miss (rare); the chain ends by design

        await answerCurrent("roll");                          // damage prompt
        await waitFor(() => logHas("attack.damageRolled"));
        await answerCurrent("apply");                         // apply prompt
        await waitFor(() => logHas("attack.applied"));

        assert.notEqual(JSON.stringify(defender.system.health), healthBefore, "the defender took damage");
        const newCards = Array.from(game.messages.values()).filter(m => m.flags?.exalted2e?.attack && !cardsBefore.has(m.id));
        assert.equal(newCards.length, 0, "this attack posted no attack card");
        assert.ok(game.messages.size >= msgBefore, "message count did not shrink");
      });
    });

    // Fails if: the auto-apply setting is ignored when the rolling user (the GM) may write to the target.
    it("[LIVE-ATTACK-04] switch on, auto-apply on: the GM applies without an apply prompt", async function () {
      await withSettings({ ephemeral: true, autoApply: true }, async () => {
        setAttackEphemeralReady(true);
        const { attacker, defender, weapon } = await setup("LiveA4");
        const healthBefore = JSON.stringify(defender.system.health);

        await attackThroughDialog(attacker, weapon, defender);
        await answerCurrent("hit");
        await waitFor(() => logHas("attack.defense"));
        const defense = live().log.entries().find(e => e.type === "attack.defense");
        if (/Missed/i.test(defense.title)) this.skip();

        await answerCurrent("roll");
        await waitFor(() => logHas("attack.applied"));
        assert.notEqual(JSON.stringify(defender.system.health), healthBefore, "the defender took damage");
        assert.equal(live().modals.current(), null, "no apply prompt was shown");
      });
    });
  });
}
