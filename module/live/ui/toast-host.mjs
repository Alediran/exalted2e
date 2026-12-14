// module/live/ui/toast-host.mjs
import { entryIcon } from "../log-filter.mjs";

// Plain-DOM toast renderer. Subscribes to a ToastQueue. Uses textContent only (no HTML injection).

const HOVER_GRACE_MS = 2000;

export class ToastHost {
  #queue; #onOpen; #onUndo; #canUndo; #tracker; #onHoming; #canHoming; #homingTracker; #lockTracker; #unsubLock = null; #unsubHoming = null; #root = null; #unsub = null; #unsubTracker = null; #timers = new Map();

  /** @param {{ queue: import("../toast-queue.mjs").ToastQueue, onOpen?: (toast) => void, onUndo?: (entry) => void, canUndo?: (undo) => boolean, tracker?: import("../undo-tracker.mjs").UndoTracker|null }} deps */
  constructor({ queue, onOpen = () => {}, onUndo = () => {}, canUndo = () => false, tracker = null, onHoming = () => {}, canHoming = () => false, homingTracker = null, lockTracker = null }) {
    this.#lockTracker = lockTracker;
    this.#queue = queue; this.#onOpen = onOpen; this.#onUndo = onUndo; this.#canUndo = canUndo; this.#tracker = tracker;
    this.#onHoming = onHoming; this.#canHoming = canHoming; this.#homingTracker = homingTracker;
  }

  mount() {
    if (this.#root) return;
    this.#root = document.createElement("div");
    this.#root.id = "ex2e-live-toasts";
    this.#root.className = "ex2e-live-toasts";
    document.body.append(this.#root);
    this.#unsub = this.#queue.subscribe(() => this.#render());
    this.#unsubTracker = this.#tracker?.subscribe(() => this.#refreshUndo()) ?? null;
    this.#unsubHoming = this.#homingTracker?.subscribe(() => this.#refreshHoming()) ?? null;
    this.#unsubLock = this.#lockTracker?.subscribe(() => this.#refreshUndo()) ?? null;
    this.#render();
  }

  unmount() {
    this.#unsubHoming?.();
    this.#unsubHoming = null;
    this.#unsubLock?.();
    this.#unsubLock = null;
    this.#unsub?.();
    this.#unsubTracker?.();
    this.#unsubTracker = null;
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
    const family = toast.event?.family ?? toast.family;
    if (family) el.dataset.family = family;
    const head = document.createElement("div");
    head.className = "ex2e-live-toast-head";
    const icon = document.createElement("i");
    icon.className = `ex2e-live-toast-icon ${entryIcon({ family, icon: toast.event?.icon ?? toast.icon })}`;
    const title = document.createElement("span");
    title.className = "ex2e-live-toast-title";
    title.textContent = toast.title;
    head.append(icon, title);
    el.append(head);
    for (const line of toast.lines ?? []) {
      const l = document.createElement("div");
      l.className = "ex2e-live-toast-line";
      l.textContent = line;
      el.append(l);
    }
    const undo = toast.event?.payload?.undo;
    if (undo && this.#canUndo(undo)) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ex2e-btn ex2e-btn--ghost ex2e-live-toast-undo";
      btn.dataset.undoFor = toast.event.id;
      btn.textContent = game.i18n.localize("EX2E.LiveUndo");
      btn.hidden = this.#undoHidden(toast.event.id);
      btn.addEventListener("click", ev => {
        ev.stopPropagation();
        this.#onUndo({ id: toast.event.id, title: toast.title, undo });
      });
      el.append(btn);
    }
    const homing = toast.event?.payload?.homing;
    const homingEntry = homing ? { id: toast.event.id, title: toast.title, homing } : null;
    if (homingEntry && this.#canHoming(homingEntry)) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ex2e-btn ex2e-btn--ghost ex2e-live-toast-homing";
      btn.dataset.homingFor = toast.event.id;
      btn.textContent = game.i18n.localize("EX2E.LiveHomingButton");
      btn.hidden = !!this.#homingTracker?.isUndone(toast.event.id);
      btn.addEventListener("click", ev => {
        ev.stopPropagation();
        this.#onHoming(homingEntry);
      });
      el.append(btn);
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

  #refreshUndo() {
    if (!this.#root) return;
    for (const btn of this.#root.querySelectorAll("[data-undo-for]")) {
      btn.hidden = this.#undoHidden(btn.dataset.undoFor);
    }
  }

  /** Hidden once undone, or once the attack flow reached damage. */
  #undoHidden(eventId) {
    return !!this.#tracker?.isUndone(eventId) || !!this.#lockTracker?.isUndone(eventId);
  }

  #refreshHoming() {
    if (!this.#root) return;
    for (const btn of this.#root.querySelectorAll("[data-homing-for]")) {
      btn.hidden = !!this.#homingTracker?.isUndone(btn.dataset.homingFor);
    }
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
