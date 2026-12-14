import { buttonClass, decoratePromptConfig, decorateWaitConfig, normalizeChoices, shouldConfirmOnEnter } from "../helpers/dialog-options.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
// Resolved per call so tests and Quench can stub DialogV2 after this module loads.
const dialogV2 = () => foundry.applications.api.DialogV2;

/**
 * Base for form dialogs. A subclass sets PARTS (and any extra DEFAULT_OPTIONS),
 * implements _collect(), and callers use `await MyDialog.prompt(options)`.
 * Never set `tag: "dialog"`: with height "auto" it breaks horizontal positioning.
 */
export class Ex2eDialog extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes:  ["exalted2e", "roll-dialog"],
    position: { width: 480, height: "auto" },
    window:   { resizable: false, minimizable: false },
    actions:  { confirm: Ex2eDialog.#onConfirm, cancel: Ex2eDialog.#onCancel },
  };

  #resolve; #resolved = false;

  constructor(options = {}, resolve = () => {}) {
    super(options);
    this.#resolve = resolve;
  }

  /** Subclass hook. Return the result to resolve with, or undefined to keep the dialog open. May be async. */
  _collect() { return true; }

  #finish(value) {
    if (this.#resolved) return;
    this.#resolved = true;
    this.#resolve(value);
  }

  static async #onConfirm() {
    const value = await this._collect();
    if (value === undefined) return;
    this.#finish(value);
    this.close();
  }

  static #onCancel() {
    this.#finish(null);
    this.close();
  }

  async _onFirstRender(context, options) {
    await super._onFirstRender?.(context, options);
    this.element.addEventListener("keydown", ev => {
      if (!shouldConfirmOnEnter(ev)) return;
      ev.preventDefault();
      Ex2eDialog.#onConfirm.call(this);
    });
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    this.element.querySelector("input:not([type=hidden]), select, textarea")?.focus();
  }

  _onClose(options) {
    this.#finish(null);
    super._onClose?.(options);
  }

  static prompt(options = {}) {
    return new Promise(resolve => new this(options, resolve).render({ force: true }));
  }
}

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

// DialogV2 localizes button labels itself and sets them with innerText, so pass i18n keys
// or plain text (never HTML) as labels and use the `icon` property for icons.

/**
 * Yes/No confirm. Resolves true, false, or null if closed. `danger` makes Yes red.
 * Wraps DialogV2.confirm (so test stubs of it keep working); `yes`/`no` are labels (i18n keys or text).
 */
export async function ex2eConfirm({ title, body = "", danger = false, yes, no, yesIcon, noIcon, modal } = {}) {
  return dialogV2().confirm({
    window: { title },
    classes: ["exalted2e", "roll-dialog"],
    content: body,
    rejectClose: false,
    ...(modal !== undefined ? { modal } : {}),
    yes: { label: yes ?? "COMMON.Yes", ...(yesIcon ? { icon: yesIcon } : {}), default: true, class: buttonClass(danger ? "danger" : "primary") },
    no:  { label: no  ?? "COMMON.No",  ...(noIcon ? { icon: noIcon } : {}), default: false, class: buttonClass("default") },
  });
}

/**
 * Pick one (buttons) or many (checkboxes). Resolves the choice id, an array of ids (multi), or null.
 * `choices`: strings or { id, label, icon, variant }.
 */
export async function ex2ePick({ title, body = "", choices = [], multi = false } = {}) {
  const items = normalizeChoices(choices);
  if (!multi) {
    return dialogV2().wait({
      window: { title },
      classes: ["exalted2e", "roll-dialog"],
      content: body,
      rejectClose: false,
      buttons: items.map(c => ({
        action: c.id,
        label: c.label,
        ...(c.icon ? { icon: c.icon } : {}),
        class: buttonClass(c.variant),
        callback: () => c.id,
      })),
    });
  }
  const list = items.map(c =>
    `<label><input type="checkbox" name="pick" value="${esc(c.id)}"> ${esc(c.label)}</label>`).join("");
  const result = await dialogV2().wait({
    window: { title },
    classes: ["exalted2e", "roll-dialog"],
    content: `${body}<div class="ex2e-choice-list">${list}</div>`,
    rejectClose: false,
    buttons: [
      { action: "ok", label: "EX2E.Confirm", default: true, class: buttonClass("primary"),
        callback: (ev, button, dialog) =>
          [...dialog.element.querySelectorAll("input[name=pick]:checked")].map(i => i.value) },
      // A null callback result falls back to the action name, so cancel arrives as the string "cancel".
      { action: "cancel", label: "EX2E.Cancel", class: buttonClass("default"), callback: () => null },
    ],
  });
  return Array.isArray(result) ? result : null;
}

/** DialogV2.prompt with kit classes and a kit OK button. Same return value as DialogV2.prompt. */
export function ex2ePrompt(config = {}) {
  return dialogV2().prompt(decoratePromptConfig(config));
}

/** DialogV2.wait with kit classes and kit buttons. Same return value as DialogV2.wait. */
export function ex2eWait(config = {}) {
  return dialogV2().wait(decorateWaitConfig(config));
}
