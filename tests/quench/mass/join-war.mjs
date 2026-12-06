import { waitFor } from "../_helpers/wait.mjs";

export function registerMassCombatJoinWar(context) {
  const { describe, it, assert } = context;

  describe("Join War Dialog smoke", () => {
    // Fails if: createCombatant stops opening the Join War dialog for a unit combatant, the
    // dialog stops rendering, cancel stops resolving null / closing, or confirm stops saving the
    // manual tick as joinBattleSuccesses and resolving it.
    //
    // The createCombatant hook (hooks/combat-flow.mjs) opens this dialog BY ITSELF for every unit
    // combatant, and the dialog has a fixed id: a second dialog opened by the test would clash
    // with it (Foundry skips a render when another dialog with the same id is still rendering).
    // So this test uses the dialog the hook opens, and only calls prompt() itself once that one
    // is closed.
    it("[MASS-JOINWAR-01] adding a unit combatant opens the Join War dialog; cancel resolves null, confirm saves the tick", async function () {
      this.timeout(40000);   // the first run after a reload also loads templates
      const { JoinWarDialog } = await import("/systems/exalted2e/module/apps/join-war-dialog.mjs");
      assert.ok(typeof JoinWarDialog === "function", "JoinWarDialog should be a class");

      const DIALOG_ID = "ex2e-join-war-dialog";
      // Record every dialog that renders and every prompt() call (with its promise), so the
      // test clicks the exact dialog and awaits the exact promise of the call it is checking.
      const dialogs = [];
      const prompts = [];
      const originalRender = JoinWarDialog.prototype.render;
      const originalPrompt = JoinWarDialog.prompt;
      JoinWarDialog.prototype.render = function (...args) {
        if (!dialogs.includes(this)) dialogs.push(this);
        return originalRender.apply(this, args);
      };
      JoinWarDialog.prompt = function (...args) {
        const promise = originalPrompt.apply(this, args);
        prompts.push(promise);
        return promise;
      };

      const describeDialog = (d) => d
        ? `state=${d.state} rendered=${d.rendered} hasElement=${!!d.element} dialogs=${dialogs.length} prompts=${prompts.length}`
        : `no dialog yet (dialogs=${dialogs.length} prompts=${prompts.length})`;
      const until = async (label, predicate, ms = 15000) => {
        try { return await waitFor(predicate, { timeoutMs: ms }); }
        catch (_e) { throw new Error(`${label}: not true within ${ms}ms; ${describeDialog(dialogs.at(-1))}`); }
      };
      // The timer is cleared when the promise settles: a timer left running would reject
      // later with nobody listening, and Mocha would blame this test.
      const within = (promise, label, ms = 15000) => {
        let timer;
        const stalled = new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(`stalled at: ${label}; ${describeDialog(dialogs.at(-1))}`)), ms);
        });
        return Promise.race([promise, stalled]).finally(() => clearTimeout(timer));
      };
      const rendered = async (dialog) => {
        await until("dialog rendered with its manual tick input", () => dialog.rendered && dialog.element?.querySelector("input[name='manualTick']"));
        return dialog;
      };

      let unit, combat;
      try {
        // Nothing may be open before the test starts.
        await foundry.applications.instances.get(DIALOG_ID)?.close();
        await until("older dialog closed at the start", () => !foundry.applications.instances.get(DIALOG_ID));

        unit = await Actor.create({
          name: "JoinWar Test Unit", type: "unit",
          system: { magnitude: { value: 3, max: 3 }, drill: 1, endurance: 2, morale: 3 }
        });
        combat = await Combat.create({ scene: null });

        // Adding the unit opens the dialog by itself (createCombatant hook).
        const [combatant] = await combat.createEmbeddedDocuments("Combatant", [{ actorId: unit.id, hidden: false }]);
        await until("the createCombatant hook opened a Join War prompt", () => prompts.length === 1 && dialogs.length >= 1);
        let dialog = await rendered(dialogs.at(-1));
        assert.strictEqual(dialog._combatant.id, combatant.id, "the dialog is for the unit combatant that was added");
        assert.include(dialog.element.textContent, unit.name, "dialog shows the unit name");

        // Cancel: resolves null, closes, records nothing.
        dialog.element.querySelector("[data-action='cancel']").click();
        assert.isNull(await within(prompts[0], "cancel did not resolve the prompt"), "cancel resolves null");
        await until("dialog closed after cancel", () => !foundry.applications.instances.get(DIALOG_ID));
        assert.isUndefined(combatant.getFlag("exalted2e", "joinBattleSuccesses"), "cancel records no successes");

        // Confirm with a manual tick: resolves that value and stores it on the combatant.
        // The first dialog is closed, so a prompt opened here has the id to itself.
        const confirmed = JoinWarDialog.prompt(combatant, combat);
        dialog = await rendered(dialogs.at(-1));
        assert.strictEqual(dialog._combatant.id, combatant.id, "the second dialog is for the same combatant");
        dialog.element.querySelector("input[name='manualTick']").value = "3";
        dialog.element.querySelector("[data-action='confirm']").click();
        assert.strictEqual(
          await within(confirmed, "confirm did not resolve the prompt (flag write or _recomputeTicks stalled)"),
          3, "confirm resolves the manual value"
        );
        assert.strictEqual(
          game.combats.get(combat.id).combatants.get(combatant.id).getFlag("exalted2e", "joinBattleSuccesses"),
          3, "joinBattleSuccesses stored on the combatant"
        );
        await until("dialog closed after confirm", () => !foundry.applications.instances.get(DIALOG_ID));
      } finally {
        JoinWarDialog.prototype.render = originalRender;
        JoinWarDialog.prompt = originalPrompt;
        await foundry.applications.instances.get(DIALOG_ID)?.close();
        await combat?.delete();
        await unit?.delete();
      }
    });
  });
}
