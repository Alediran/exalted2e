import { moteCostString } from "../rolls/activation-ledger.mjs";
import { Ex2eDialog } from "../apps/ex2e-dialog.mjs";

/**
 * CounterattackDialog — Step 9. The defender picks which Counterattack-
 * keyword Charm to activate and which weapon/mode to use for the reflexive
 * attack back at the original attacker.
 *
 * Resolves to `{ charmId, weaponId, modeIndex }` on confirm, or `null` if
 * cancelled.
 */
export class CounterattackDialog extends Ex2eDialog {

  static DEFAULT_OPTIONS = {
    id:      "ex2e-counterattack-dialog",
    classes: ["exalted2e", "roll-dialog"],
    position: { width: 400, height: "auto" },
    window: {
      title:     "EX2E.CounterattackDialogTitle",
      resizable: false
    }
  };

  static PARTS = {
    form: { template: "systems/exalted2e/templates/dialog/counterattack-dialog.hbs" }
  };

  constructor(options = {}, resolve) {
    super(options, resolve);
    this._data = {
      charms:       options.charms       ?? [],
      weaponModes:  options.weaponModes  ?? [],
      targetName:   options.targetName   ?? null
    };
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    return {
      ...context,
      targetName: this._data.targetName,
      charms: this._data.charms.map(c => {
        const cost = c.system.cost ?? {};
        const parts = [];
        const mStr = moteCostString(cost); if (mStr) parts.push(mStr);
        return { id: c.id, name: c.name, costLabel: parts.join(" · ") };
      }),
      weaponModes: this._data.weaponModes
    };
  }

  _collect() {
    const form = this.element.querySelector("form");
    const fd   = new foundry.applications.ux.FormDataExtended(form);
    const data = fd.object;

    const charmId = data.charmId;
    const weaponMode = data.weaponMode;  // encoded as "<weaponId>::<modeIndex>"
    if (!charmId || !weaponMode) {
      ui.notifications.warn(game.i18n.localize("EX2E.CounterattackPickRequired"));
      return undefined;
    }
    const [weaponId, modeIdxStr] = weaponMode.split("::");
    return {
      charmId,
      weaponId,
      modeIndex: parseInt(modeIdxStr) || 0
    };
  }
}
