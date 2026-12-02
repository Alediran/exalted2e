import { assertTestWorld, getTestScene }     from "../_helpers/world.mjs";
import { sweep, register, cleanupOnAfter }   from "../_helpers/cleanup.mjs";
import { createTempCharacter }               from "../_helpers/actors.mjs";
import { placeToken }                        from "../_helpers/scenes.mjs";
import {
  startTempCombat, advanceToActor, commitAction
} from "../_helpers/combat.mjs";
import { stubSorceryCastDialog }             from "../_helpers/dialogs.mjs";
import { createTempSpell }                   from "../_helpers/items.mjs";
import { lastChatMessage }                   from "../_helpers/messages.mjs";

/** Set a pending action with a non-sorcery actionKey to drive the abort path. */
async function setNonSorceryPending(combatant) {
  await combatant.update({
    "flags.exalted2e.pendingAction": {
      actionKey: "Attack", label: "Attack", speed: 5,
      dvPenalty: 0, abortable: false, dvEffectId: null
    }
  });
}

export function registerSorceryShapingFocused(context) {
  const { describe, it, before, afterEach, assert } = context;

  describe("sorcery shaping (focused)", function () {
    before(assertTestWorld);
    afterEach(sweep);

    /** Common setup: caster, bystander, combat, spell. Returns context. */
    async function setupCasterAndSpell({
      circle = 1,
      motes = 5,
      willpower = 1,
      casterPeripheral = 30,    // way more than motes cost
      casterPersonal   = 10,
      casterWp         = 5
    } = {}) {
      const caster = await createTempCharacter({
        name: "Caster",
        per: 3,    // any sane stats
      });
      const bystander = await createTempCharacter({ name: "Bystander" });
      // Configure mote/WP pools to specific values. Essence is bumped to
      // 5 so prepareDerivedData's computed `motes.*.max` (a function of
      // essence/wp/virtues for the actor's exalt type) doesn't fall
      // below the test's persisted pool values — otherwise recoverMotes
      // would clamp refunds to the small derived max instead of restoring
      // to the value the test set.
      await caster.update({
        "system.essence.value":          5,
        "system.motes.peripheral.value": casterPeripheral,
        "system.motes.peripheral.max":   casterPeripheral,
        "system.motes.personal.value":   casterPersonal,
        "system.motes.personal.max":     casterPersonal,
        "system.willpower.value":        casterWp,
        "system.willpower.max":          casterWp,
        // Ensure the caster has the initiation to cast (sorcery initiation ≥ circle).
        "system.sorcery.initiation":     circle
      });
      const sc = getTestScene();
      await placeToken(caster, sc, { x: 0, y: 0 });
      await placeToken(bystander, sc, { x: 100, y: 0 });
      const combat = await startTempCombat([caster, bystander], {
        jbStubsByActorId: { [caster.id]: 5, [bystander.id]: 0 }  // caster goes first
      });
      await advanceToActor(combat, caster);
      const combatant = combat.combatants.find(c => c.actorId === caster.id);
      const spell = await createTempSpell(caster, { circle, motes, willpower });
      return { caster, bystander, combat, combatant, spell };
    }

    // 1. First-shape happy path: motes spent, AE stamped, multiTickAction set.
    it("[SORCERY-SHAPING-01] first-shape: spends motes, stamps sticky DV AE, sets multiTickAction", async function () {
      const { caster, combatant, spell } = await setupCasterAndSpell({
        circle: 1, motes: 5, willpower: 1, casterPeripheral: 10, casterPersonal: 0
      });
      await stubSorceryCastDialog([{ ok: true }]);
      const { castSpellFlow } = await import("../../../module/ui/cast-spell-flow.mjs");
      await castSpellFlow(spell);

      // Motes spent from peripheral.
      assert.equal(caster.system.motes.peripheral.value, 5,
        "5 motes spent from peripheral (10 - 5 = 5)");
      // multiTickAction set with sorcery key + first-shape state.
      const action = combatant.flags?.exalted2e?.multiTickAction;
      assert.ok(action, "multiTickAction set");
      assert.equal(action.actionKey, "sorcery");
      assert.equal(action.state.spellId, spell.id);
      assert.equal(action.state.totalShapeActions, 1, "circle-1 spell → 1 shape action");
      assert.equal(action.state.completedShapeActions, 0);
      // Sticky DV AE stamped.
      const dvAe = caster.effects.find(e =>
        e.flags?.exalted2e?.dvPenalty?.type === "sorcery-shape"
      );
      assert.ok(dvAe, "sorcery-shape DV AE stamped");
      assert.equal(dvAe.flags.exalted2e.dvSticky, true);
      assert.equal(dvAe.flags.exalted2e.dvRefreshable, true);
      assert.equal(dvAe.flags.exalted2e.dvPenalty.value, 2,
        "circle-1 shape penalty = 2");
    });

    // 2. First-shape with cancel: no state changes
    it("[SORCERY-SHAPING-02] first-shape: cancel → no spend, no AE, no multiTickAction", async function () {
      const { caster, combatant, spell } = await setupCasterAndSpell();
      await stubSorceryCastDialog([{ ok: false }]);
      const { castSpellFlow } = await import("../../../module/ui/cast-spell-flow.mjs");
      await castSpellFlow(spell);

      assert.equal(caster.system.motes.peripheral.value, 30, "no motes spent");
      assert.notOk(combatant.flags?.exalted2e?.multiTickAction, "no multiTickAction");
      assert.notOk(
        caster.effects.find(e => e.flags?.exalted2e?.dvPenalty?.type === "sorcery-shape"),
        "no sorcery-shape AE"
      );
    });

    // 3. Circle-2 spell: totalShapeActions = 2
    it("[SORCERY-SHAPING-03] first-shape with circle-2 spell: totalShapeActions = 2", async function () {
      const { combatant, spell } = await setupCasterAndSpell({ circle: 2, motes: 5 });
      await stubSorceryCastDialog([{ ok: true }]);
      const { castSpellFlow } = await import("../../../module/ui/cast-spell-flow.mjs");
      await castSpellFlow(spell);

      const action = combatant.flags.exalted2e.multiTickAction;
      assert.equal(action.state.totalShapeActions, 2);
      assert.equal(action.state.completedShapeActions, 0);
    });

    // 4. Continue-shape: completedShapeActions bumps after a sorceryShape commit
    // Fails if: committing the first sorceryShape action stops bumping completedShapeActions or drops the multiTickAction
    it("[SORCERY-SHAPING-04] continue-shape: completedShapeActions bumps from 0→1 on sorceryShape commit", async function () {
      const { caster, combat, combatant, spell } = await setupCasterAndSpell({
        circle: 2, motes: 5
      });
      await stubSorceryCastDialog([{ ok: true }]);
      const { castSpellFlow } = await import("../../../module/ui/cast-spell-flow.mjs");
      await castSpellFlow(spell);

      // After first castSpellFlow call: pendingAction = sorceryShape (first shape).
      // Commit it → planSorceryCommit returns "continue", bumps completedShapeActions.
      await commitAction(combat, caster, 5);

      const action = combatant.flags.exalted2e.multiTickAction;
      assert.ok(action, "multiTickAction persists (still mid-shape, 1/2)");
      assert.equal(action.state.completedShapeActions, 1, "bumped to 1");
    });

    // 5. Continue-shape via castSpellFlow writes pendingAction without prompting
    it("[SORCERY-SHAPING-05] castSpellFlow during mid-shape writes continue-shape pendingAction without dialog", async function () {
      const { caster, combat, combatant, spell } = await setupCasterAndSpell({
        circle: 2, motes: 5
      });
      // First shape via dialog.
      await stubSorceryCastDialog([{ ok: true }]);
      const { castSpellFlow } = await import("../../../module/ui/cast-spell-flow.mjs");
      await castSpellFlow(spell);
      await commitAction(combat, caster, 5);  // completedShapeActions → 1

      // Now mid-shape (1/2). Calling castSpellFlow again should write the
      // continue-shape pendingAction without invoking the dialog. Stub
      // queue is empty; if the production code calls prompt, it'd throw.
      await castSpellFlow(spell);
      const pending = combatant.flags?.exalted2e?.pendingAction;
      assert.ok(pending, "pendingAction set");
      assert.equal(pending.actionKey, "sorceryShape");
      assert.equal(pending.spellId, spell.id);
    });

    // 6. Cast triggered: castSpellFlow at completedShapeActions=totalShapeActions writes sorceryCast
    it("[SORCERY-SHAPING-06] castSpellFlow at completedShapeActions=totalShapeActions writes sorceryCast pendingAction", async function () {
      const { caster, combat, combatant, spell } = await setupCasterAndSpell({
        circle: 1, motes: 5
      });
      await stubSorceryCastDialog([{ ok: true }]);
      const { castSpellFlow } = await import("../../../module/ui/cast-spell-flow.mjs");
      await castSpellFlow(spell);
      await commitAction(combat, caster, 5);  // completedShapeActions → 1

      // Now at 1/1 (ready to cast). Next castSpellFlow writes sorceryCast.
      await castSpellFlow(spell);
      const pending = combatant.flags.exalted2e.pendingAction;
      assert.equal(pending.actionKey, "sorceryCast", "transitions to cast stage");
    });

    // 7. Cast committed: postCastChatCard fires; multiTickAction cleared
    it("[SORCERY-SHAPING-07] committing sorceryCast posts the spell-cast chat card and clears multiTickAction", async function () {
      const { caster, combat, combatant, spell } = await setupCasterAndSpell({
        circle: 1, motes: 5
      });
      await stubSorceryCastDialog([{ ok: true }]);
      const { castSpellFlow } = await import("../../../module/ui/cast-spell-flow.mjs");
      await castSpellFlow(spell);  // first shape
      await commitAction(combat, caster, 5);
      await castSpellFlow(spell);  // sorceryCast pending
      const messageCountBefore = game.messages.size;

      // After the first commit, caster has actedThisTick=true; bystander
      // (free + unacted) becomes combat.combatant. Walk the wheel forward
      // until caster is current again so the second commit can run.
      // sorceryHandler.onTick is a no-op (commit-driven), so the
      // multiTickAction state is preserved across the intermediate ticks.
      await advanceToActor(combat, caster);
      await commitAction(combat, caster, 5);  // commit sorceryCast → cast

      assert.equal(game.messages.size, messageCountBefore + 1,
        "exactly one new chat message (the spell-cast card)");
      assert.notOk(combatant.flags?.exalted2e?.multiTickAction,
        "multiTickAction cleared after cast");
      // The created message should reference the spell name.
      const lastMsg = Array.from(game.messages.values()).at(-1);
      register(lastMsg);  // ensure cleanup
      assert.ok(lastMsg.content.includes(spell.name),
        "chat card mentions the spell name");
      // After Task 2: message should carry spellCast flags.
      const flags = lastMsg.flags?.exalted2e?.spellCast;
      assert.ok(flags,                           "spellCast flags stored on message");
      assert.equal(flags.spellId,    spell.id,  "flags.spellId matches spell");
      assert.equal(flags.actorId,    caster.id, "flags.actorId matches actor");
      assert.equal(flags.tradition,  "sorcery", "flags.tradition");
      assert.equal(flags.circle,     1,         "flags.circle");
      assert.equal(flags.motesFromPrimary,   5, "5m from peripheral");
      assert.equal(flags.motesFromSecondary, 0, "no overflow");
      assert.equal(flags.wpCommitted,        1, "1 WP committed");
      assert.equal(flags.reversed,       false, "not yet reversed");
    });

    // 8. Mote spend overflow: peripheral exhausted, overflow into personal
    it("[SORCERY-SHAPING-08] mote spend: peripheral first, overflow into personal", async function () {
      // peripheral=2, cost=5 → fromPrimary=2, fromSecondary=3
      const { caster, combatant, spell } = await setupCasterAndSpell({
        circle: 1, motes: 5,
        casterPeripheral: 2, casterPersonal: 10
      });
      await stubSorceryCastDialog([{ ok: true }]);
      const { castSpellFlow } = await import("../../../module/ui/cast-spell-flow.mjs");
      await castSpellFlow(spell);

      assert.equal(caster.system.motes.peripheral.value, 0, "peripheral drained");
      assert.equal(caster.system.motes.personal.value,   7, "personal: 10-3=7");
      const action = combatant.flags.exalted2e.multiTickAction;
      assert.equal(action.state.motesFromPrimary, 2);
      assert.equal(action.state.motesFromSecondary, 3);
      assert.equal(action.state.primaryPool,   "peripheral");
      assert.equal(action.state.secondaryPool, "personal");
    });

    // 9. Willpower spend
    it("[SORCERY-SHAPING-09] first-shape: willpower spent by the spell's WP cost", async function () {
      const { caster, spell } = await setupCasterAndSpell({
        circle: 1, motes: 5, willpower: 2, casterWp: 5
      });
      await stubSorceryCastDialog([{ ok: true }]);
      const { castSpellFlow } = await import("../../../module/ui/cast-spell-flow.mjs");
      await castSpellFlow(spell);

      assert.equal(caster.system.willpower.value, 3, "5 - 2 = 3 willpower remaining");
    });

    // 10. Shape AE structure
    it("[SORCERY-SHAPING-10] shape AE has the correct dvPenalty + flag shape", async function () {
      const { caster, spell } = await setupCasterAndSpell({ circle: 2 });
      await stubSorceryCastDialog([{ ok: true }]);
      const { castSpellFlow } = await import("../../../module/ui/cast-spell-flow.mjs");
      await castSpellFlow(spell);

      const dvAe = caster.effects.find(e =>
        e.flags?.exalted2e?.dvPenalty?.type === "sorcery-shape"
      );
      assert.ok(dvAe);
      // Circle-2 → shape penalty = 3 (per SHAPE_DV_BY_CIRCLE in sorcery-math.mjs).
      assert.equal(dvAe.flags.exalted2e.dvPenalty.value, 3);
      assert.equal(dvAe.flags.exalted2e.dvSticky,      true);
      assert.equal(dvAe.flags.exalted2e.dvRefreshable, true);
    });

    // 11. Abort via different action: pool-accurate refund + AE cleared
    it("[SORCERY-SHAPING-11] abort: refunds motes/WP pool-accurately and clears the shape AE", async function () {
      const { caster, combat, combatant, spell } = await setupCasterAndSpell({
        circle: 1, motes: 5, willpower: 2,
        casterPeripheral: 30, casterPersonal: 10, casterWp: 5
      });
      await stubSorceryCastDialog([{ ok: true }]);
      const { castSpellFlow } = await import("../../../module/ui/cast-spell-flow.mjs");
      await castSpellFlow(spell);
      // After cast flow: peripheral=25, wp=3, sticky AE present.

      // Now commit a non-sorcery action — onCommitOther fires, planSorceryCommit
      // returns "interrupt", refundCommittedCosts runs.
      await setNonSorceryPending(combatant);
      await commitAction(combat, caster, 5);

      assert.equal(caster.system.motes.peripheral.value, 30, "motes fully refunded");
      assert.equal(caster.system.willpower.value, 5,         "wp fully refunded");
      assert.notOk(
        caster.effects.find(e => e.flags?.exalted2e?.dvPenalty?.type === "sorcery-shape"),
        "shape AE deleted"
      );
      assert.notOk(combatant.flags?.exalted2e?.multiTickAction,
        "multiTickAction cleared");
    });

    // 12. Multi-pool refund accuracy: overflow spend refunds both pools correctly
    it("[SORCERY-SHAPING-12] abort: multi-pool refund (peripheral overflow → personal) restores both pools", async function () {
      // peripheral=2, cost=5 → fromPrimary=2, fromSecondary=3
      const { caster, combat, combatant, spell } = await setupCasterAndSpell({
        circle: 1, motes: 5, willpower: 0,
        casterPeripheral: 2, casterPersonal: 10, casterWp: 1
      });
      await stubSorceryCastDialog([{ ok: true }]);
      const { castSpellFlow } = await import("../../../module/ui/cast-spell-flow.mjs");
      await castSpellFlow(spell);
      // After cast flow: peripheral=0, personal=7.

      await setNonSorceryPending(combatant);
      await commitAction(combat, caster, 5);

      // Refund: 2 motes back to peripheral, 3 motes back to personal.
      assert.equal(caster.system.motes.peripheral.value, 2,
        "peripheral fully restored to original 2");
      assert.equal(caster.system.motes.personal.value, 10,
        "personal fully restored to original 10");
    });

    // 13. Out-of-combat cast
    it("[SORCERY-SHAPING-13] out-of-combat: cast spends costs and posts card with spellCast flags", async function () {
      // No combat created — castSpellFlow must handle this without a combatant.
      const caster = await createTempCharacter({ name: "OOC Caster" });
      await caster.update({
        "system.essence.value":          5,
        "system.motes.peripheral.value": 30,
        "system.motes.peripheral.max":   30,
        "system.motes.personal.value":   10,
        "system.motes.personal.max":     10,
        "system.willpower.value":        5,
        "system.willpower.max":          5,
        "system.sorcery.initiation":     1
      });
      const spell = await createTempSpell(caster, { circle: 1, motes: 5, willpower: 1 });
      await stubSorceryCastDialog([{ ok: true }]);
      const { castSpellFlow } = await import("../../../module/ui/cast-spell-flow.mjs");
      const msgCountBefore = game.messages.size;

      await castSpellFlow(spell);

      assert.equal(game.messages.size, msgCountBefore + 1, "one new chat message posted");

      const msg = lastChatMessage();
      register(msg);
      assert.ok(msg.content.includes(spell.name), "card mentions spell name");

      assert.equal(caster.system.motes.peripheral.value, 25, "5m spent from peripheral");
      assert.equal(caster.system.willpower.value,         4, "1 WP spent");

      const flags = msg.flags?.exalted2e?.spellCast;
      assert.ok(flags,                              "spellCast flags on message");
      assert.equal(flags.spellId,     spell.id,    "flags.spellId");
      assert.equal(flags.actorId,     caster.id,   "flags.actorId");
      assert.equal(flags.tradition,   "sorcery",   "flags.tradition");
      assert.equal(flags.circle,      1,           "flags.circle");
      assert.equal(flags.motesFromPrimary,   5,   "motesFromPrimary");
      assert.equal(flags.motesFromSecondary, 0,   "no overflow");
      assert.equal(flags.wpCommitted,        1,   "wpCommitted");
      assert.equal(flags.reversed,       false,   "not reversed");
    });

    // ── DOM helpers for Reverse button tests ──────────────────────────────
    async function waitForSpell(predicate, { timeoutMs = 2000, intervalMs = 25 } = {}) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (await predicate()) return true;
        await new Promise(r => setTimeout(r, intervalMs));
      }
      return false;
    }

    function findReverseSpellButton(messageId) {
      const root = document.querySelector(`[data-message-id="${messageId}"]`);
      return root?.querySelector?.(".btn-reverse-spell") ?? null;
    }

    async function clickReverseSpellButton(message) {
      const ok = await waitForSpell(() => !!findReverseSpellButton(message.id));
      if (!ok) throw new Error("clickReverseSpellButton: button never rendered");
      findReverseSpellButton(message.id).click();
      await waitForSpell(() =>
        !!game.messages.get(message.id)?.flags?.exalted2e?.spellCast?.reversed
      );
    }

    /** OOC cast helper used by reverse tests. */
    async function castOOC({ motes = 5, willpower = 1 } = {}) {
      const caster = await createTempCharacter({ name: "Rev Caster" });
      await caster.update({
        "system.essence.value":          5,
        "system.motes.peripheral.value": 30,
        "system.motes.peripheral.max":   30,
        "system.motes.personal.value":   10,
        "system.motes.personal.max":     10,
        "system.willpower.value":        5,
        "system.willpower.max":          5,
        "system.sorcery.initiation":     1
      });
      const spell = await createTempSpell(caster, { circle: 1, motes, willpower });
      await stubSorceryCastDialog([{ ok: true }]);
      const { castSpellFlow } = await import("../../../module/ui/cast-spell-flow.mjs");
      await castSpellFlow(spell);
      const msg = lastChatMessage();
      register(msg);
      register(caster);
      return { caster, spell, msg };
    }

    // 14. Reverse refunds motes + WP
    it("[SORCERY-SHAPING-14] reverse button: refunds motes/WP and sets flags.reversed", async function () {
      const { caster, msg } = await castOOC({ motes: 5, willpower: 1 });

      await clickReverseSpellButton(msg);

      assert.equal(caster.system.motes.peripheral.value, 30, "peripheral restored");
      assert.equal(caster.system.willpower.value,         5, "WP restored");
      assert.equal(
        game.messages.get(msg.id)?.flags?.exalted2e?.spellCast?.reversed, true,
        "reversed flag set to true"
      );
    });

    // 15. Double-reverse guard: button disabled after first reverse
    it("[SORCERY-SHAPING-15] reverse button: disabled after first reverse (double-refund guard)", async function () {
      const { caster, msg } = await castOOC({ motes: 5, willpower: 1 });

      await clickReverseSpellButton(msg);
      assert.equal(caster.system.motes.peripheral.value, 30, "first reverse worked");

      // Button must be disabled — `.click()` on a disabled button is a no-op.
      const btn = findReverseSpellButton(msg.id);
      assert.ok(btn?.disabled, "button is disabled after first reverse");
      assert.ok(btn?.classList.contains("is-reversed"), "button has is-reversed class");

      // Attempt a second click — must be a no-op (no second refund).
      btn.click();
      await new Promise(r => setTimeout(r, 50));
      assert.equal(caster.system.motes.peripheral.value, 30, "no second mote refund");
      assert.equal(caster.system.willpower.value,         5, "no second WP refund");
    });

    // The deleteCombat hook aborts a running shaping sequence. The combat is
    // already gone on the server then, so the teardown must refund the actor
    // and remove its DV effect without writing to the deleted combatant.
    it("[SORCERY-SHAPING-16] deleting the combat mid-shaping refunds the caster with no rejected request", async function () {
      const { caster, combat, combatant, spell } = await setupCasterAndSpell({
        circle: 1, motes: 5, willpower: 1, casterPeripheral: 30, casterPersonal: 0, casterWp: 5
      });
      await stubSorceryCastDialog([{ ok: true }]);
      const { castSpellFlow } = await import("../../../module/ui/cast-spell-flow.mjs");
      await castSpellFlow(spell);
      assert.ok(combatant.flags?.exalted2e?.multiTickAction, "shaping is under way");
      assert.equal(caster.system.motes.peripheral.value, 25, "5 motes spent");

      // Server errors reach the user through ui.notifications.error. Collect them.
      const errors = [];
      const originalError = ui.notifications.error;
      ui.notifications.error = (message, ...rest) => { errors.push(String(message)); };
      cleanupOnAfter(() => { ui.notifications.error = originalError; });

      await combat.delete();

      // The hook is not awaited by Foundry: poll for the refund.
      const deadline = Date.now() + 8000;
      while (caster.system.motes.peripheral.value !== 30 && Date.now() < deadline) {
        await new Promise(r => setTimeout(r, 50));
      }
      assert.equal(caster.system.motes.peripheral.value, 30, "motes refunded after the combat was deleted");
      // The teardown refunds first and removes the DV effect after that, so poll for it too.
      const shapeAe = () => caster.effects.find(e => e.flags?.exalted2e?.dvPenalty?.type === "sorcery-shape");
      const aeDeadline = Date.now() + 8000;
      while (shapeAe() && Date.now() < aeDeadline) {
        await new Promise(r => setTimeout(r, 50));
      }
      assert.notOk(shapeAe(), "the sticky DV effect was removed");
      await new Promise(r => setTimeout(r, 300));   // let any late rejection arrive
      assert.deepEqual(errors, [], "no request was rejected by the server");
    });
  });
}
