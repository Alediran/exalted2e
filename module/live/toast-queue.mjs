export class ToastQueue {
  #visible = [];
  #pending = [];
  #max;
  #subs = new Set();

  constructor({ max = 3 } = {}) { this.#max = max; }

  /** @returns {string} the toast id */
  push(toast) {
    const t = { ttl: 6000, ...toast };
    if (this.#visible.length < this.#max) this.#visible.push(t);
    else this.#pending.push(t);
    this.#notify();
    return t.id;
  }

  dismiss(id) {
    const i = this.#visible.findIndex(t => t.id === id);
    if (i >= 0) {
      this.#visible.splice(i, 1);
      if (this.#pending.length) this.#visible.push(this.#pending.shift());
      this.#notify();
      return true;
    }
    const j = this.#pending.findIndex(t => t.id === id);
    if (j >= 0) { this.#pending.splice(j, 1); this.#notify(); return true; }
    return false;
  }

  visible() { return [...this.#visible]; }
  pending() { return [...this.#pending]; }
  clear() { this.#visible = []; this.#pending = []; this.#notify(); }
  subscribe(fn) { this.#subs.add(fn); return () => this.#subs.delete(fn); }
  #notify() { for (const fn of this.#subs) fn(); }
}
