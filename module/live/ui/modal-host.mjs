// module/live/ui/modal-host.mjs
// Shows modals.current(). Opens the next one only after the current one is gone.

import { LivePromptModal } from "./prompt-modal.mjs";

export class ModalHost {
  #queue; #onChoice; #shown = null; #unsub = null;

  /** @param {{ queue: import("../modal-queue.mjs").ModalQueue, onChoice: (promptId:string, choice:string, event:object) => void }} deps */
  constructor({ queue, onChoice }) { this.#queue = queue; this.#onChoice = onChoice; }

  mount() {
    this.#unsub = this.#queue.subscribe(() => this.#sync());
    this.#sync();
  }

  unmount() { this.#unsub?.(); this.#shown?.forceClose(); this.#shown = null; }

  async #sync() {
    const current = this.#queue.current();
    if (this.#shown && this.#shown.promptId !== current?.id) {
      const old = this.#shown;
      this.#shown = null;
      await old.forceClose();
    }
    if (current && !this.#shown) {
      this.#shown = new LivePromptModal(current, { onChoice: this.#onChoice });
      await this.#shown.render({ force: true });
    }
  }
}
