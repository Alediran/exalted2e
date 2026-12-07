// module/live/ui/toast-host.mjs
// Plain-DOM toast renderer. Subscribes to a ToastQueue. Uses textContent only (no HTML injection).

const HOVER_GRACE_MS = 2000;

export class ToastHost {
  #queue; #onOpen; #root = null; #unsub = null; #timers = new Map();

  /** @param {{ queue: import("../toast-queue.mjs").ToastQueue, onOpen?: (toast) => void }} deps */
  constructor({ queue, onOpen = () => {} }) { this.#queue = queue; this.#onOpen = onOpen; }

  mount() {
    if (this.#root) return;
    this.#root = document.createElement("div");
    this.#root.id = "ex2e-live-toasts";
    this.#root.className = "ex2e-live-toasts";
    document.body.append(this.#root);
    this.#unsub = this.#queue.subscribe(() => this.#render());
    this.#render();
  }

  unmount() {
    this.#unsub?.();
    for (const t of this.#timers.values()) clearTimeout(t);
    this.#timers.clear();
    this.#root?.remove();
    this.#root = null;
  }

  #render() {
    if (!this.#root) return;
    const visible = this.#queue.visible();
    const ids = new Set(visible.map(t => t.id));
    for (const el of [...this.#root.children]) {
      if (!ids.has(el.dataset.id)) { this.#clearTimer(el.dataset.id); el.remove(); }
    }
    for (const toast of visible) {
      if (this.#root.querySelector(`[data-id="${CSS.escape(toast.id)}"]`)) continue;
      this.#root.append(this.#build(toast));
      this.#startTimer(toast.id, toast.ttl);
    }
  }

  #build(toast) {
    const el = document.createElement("div");
    el.className = "ex2e-live-toast";
    el.dataset.id = toast.id;
    const title = document.createElement("div");
    title.className = "ex2e-live-toast-title";
    title.textContent = toast.title;
    el.append(title);
    for (const line of toast.lines ?? []) {
      const l = document.createElement("div");
      l.className = "ex2e-live-toast-line";
      l.textContent = line;
      el.append(l);
    }
    const close = document.createElement("button");
    close.type = "button";
    close.className = "ex2e-live-toast-close";
    close.setAttribute("aria-label", game.i18n.localize("EX2E.LiveToastDismiss"));
    close.innerHTML = '<i class="fa-solid fa-xmark"></i>';
    close.addEventListener("click", ev => { ev.stopPropagation(); this.#queue.dismiss(toast.id); });
    el.append(close);
    el.addEventListener("click", () => this.#onOpen(toast));
    el.addEventListener("mouseenter", () => this.#clearTimer(toast.id));
    el.addEventListener("mouseleave", () => this.#startTimer(toast.id, HOVER_GRACE_MS));
    return el;
  }

  #startTimer(id, ms) {
    this.#clearTimer(id);
    this.#timers.set(id, setTimeout(() => this.#queue.dismiss(id), ms));
  }

  #clearTimer(id) {
    clearTimeout(this.#timers.get(id));
    this.#timers.delete(id);
  }
}
