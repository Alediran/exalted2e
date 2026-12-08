// One prompt shows at a time. The first item in the list is the current one.
export class ModalQueue {
  #items = [];
  #subs = new Set();

  get size() { return this.#items.length; }

  enqueue(item) {
    if (this.#items.some(i => i.id === item.id)) return false;
    this.#items.push(item);
    this.#notify();
    return true;
  }

  current() { return this.#items[0] ?? null; }

  /** A copy of the queue, current item first. */
  all() { return [...this.#items]; }

  remove(id) {
    const i = this.#items.findIndex(x => x.id === id);
    if (i < 0) return false;
    this.#items.splice(i, 1);
    this.#notify();
    return true;
  }

  clear() { this.#items = []; this.#notify(); }
  subscribe(fn) { this.#subs.add(fn); return () => this.#subs.delete(fn); }
  #notify() { for (const fn of this.#subs) fn(); }
}
