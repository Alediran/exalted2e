// module/live/undo-tracker.mjs
// Which events were already undone. Every client keeps its own copy, filled from "undo.done" events.

export class UndoTracker {
  #done = new Set();
  #subs = new Set();

  isUndone(eventId) { return this.#done.has(eventId); }

  mark(eventId) {
    if (this.#done.has(eventId)) return;
    this.#done.add(eventId);
    for (const fn of this.#subs) fn();
  }

  clear() { this.#done.clear(); for (const fn of this.#subs) fn(); }

  subscribe(fn) { this.#subs.add(fn); return () => this.#subs.delete(fn); }
}
