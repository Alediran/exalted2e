// module/live/ui/prompt-modal.mjs
// One prompt window. It cannot be closed with the X: the person must choose.
// The host closes it after the owner sends the "close" message.

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export class LivePromptModal extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id:       "ex2e-live-prompt",
    classes:  ["exalted2e", "ex2e-live-prompt"],
    position: { width: 420, height: "auto" },
    window:   { title: "EX2E.LivePromptTitle", resizable: false, minimizable: false },
    actions:  { choose: LivePromptModal.#onChoose },
  };

  static PARTS = {
    body: { template: "systems/exalted2e/templates/live/prompt-modal.hbs" },
  };

  #item; #onChoice; #busy = false; #allowClose = false;

  /** @param {{id:string, event:object}} item  @param {{ onChoice: (promptId:string, choice:string, event:object) => void }} deps */
  constructor(item, { onChoice }) {
    super();
    this.#item = item;
    this.#onChoice = onChoice;
  }

  get promptId() { return this.#item.id; }

  async _prepareContext(options) {
    const ctx = await super._prepareContext(options);
    const { event } = this.#item;
    return {
      ...ctx,
      header: event.prompt.header,
      title: event.display.title,
      lines: event.display.lines,
      choices: event.prompt.choices,
      busy: this.#busy,
    };
  }

  static #onChoose(event, target) {
    if (this.#busy) return;
    this.#busy = true;
    this.#onChoice(this.#item.id, target.dataset.choice, this.#item.event);
    this.render();
  }

  /** The window X does nothing. Only the host may close it. */
  async close(options = {}) {
    if (!this.#allowClose) return this;
    return super.close(options);
  }

  async forceClose() {
    this.#allowClose = true;
    return this.close({ animate: false });
  }
}
