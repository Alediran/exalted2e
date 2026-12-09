// In-memory session log. Newest first. Cleared on reload by design.

export class SessionLog {
  #items = [];
  #cap;
  #subs = new Set();

  constructor({ capacity = 200 } = {}) { this.#cap = capacity; }

  push(entry) {
    this.#items.unshift(Object.freeze({ ...entry }));
    if (this.#items.length > this.#cap) this.#items.length = this.#cap;
    this.#notify();
  }

  entries() { return [...this.#items]; }

  clear() { this.#items = []; this.#notify(); }

  subscribe(fn) { this.#subs.add(fn); return () => this.#subs.delete(fn); }

  #notify() { for (const fn of this.#subs) fn(); }
}

export function logEntryFromEvent(e) {
  return { id: e.id, ts: e.ts, flowId: e.flowId, family: e.family, type: e.type, title: e.display.title, lines: [...e.display.lines], icon: e.display.icon, undo: e.payload?.undo ?? null, homing: e.payload?.homing ?? null };
}
