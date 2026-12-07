// module/live/bus.mjs
// Local publish/subscribe. One handler failing never stops the others.

export class LiveBus {
  #subs = new Map();

  /** @returns {() => void} unsubscribe */
  on(type, fn) {
    const set = this.#subs.get(type) ?? new Set();
    set.add(fn);
    this.#subs.set(type, set);
    return () => set.delete(fn);
  }

  async emit(event) {
    const fns = [...(this.#subs.get(event.type) ?? []), ...(this.#subs.get("*") ?? [])];
    for (const fn of fns) {
      try { await fn(event); }
      catch (err) { console.error("Exalted 2e | live bus handler failed", err); }
    }
  }
}

export const bus = new LiveBus();
