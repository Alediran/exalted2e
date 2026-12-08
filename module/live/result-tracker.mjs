// module/live/result-tracker.mjs
// The flow owner waits here for the result of a step that another client runs.
// A result may arrive before the owner starts to wait, so early results are buffered.

const keyOf = (flowId, step) => `${flowId}::${step}`;

export class ResultTracker {
  #waiting = new Map();
  #buffered = new Map();

  /**
   * @param {string} flowId
   * @param {string} step
   * @param {{ timeoutMs?: number, timers?: { set: Function, clear: Function } }} [opts]
   *   timeoutMs 0 means no timeout
   * @returns {Promise<{value:any, error:string|null} | {cancelled:true} | {timedOut:true}>}
   */
  await(flowId, step, { timeoutMs = 600000, timers = { set: (fn, ms) => setTimeout(fn, ms), clear: id => clearTimeout(id) } } = {}) {
    const key = keyOf(flowId, step);
    if (this.#buffered.has(key)) {
      const value = this.#buffered.get(key);
      this.#buffered.delete(key);
      return Promise.resolve(value);
    }
    return new Promise(resolve => {
      let timer = null;
      const done = v => { if (timer !== null) timers.clear(timer); resolve(v); };
      this.#waiting.set(key, { flowId, resolve: done });
      if (timeoutMs > 0) {
        timer = timers.set(() => { this.#waiting.delete(key); resolve({ timedOut: true }); }, timeoutMs);
      }
    });
  }

  /** @returns {boolean} true when someone was waiting */
  deliver(flowId, step, payload) {
    const key = keyOf(flowId, step);
    const result = { value: payload?.value ?? null, error: payload?.error ?? null };
    const w = this.#waiting.get(key);
    if (w) {
      this.#waiting.delete(key);
      w.resolve(result);
      return true;
    }
    this.#buffered.set(key, result);
    return false;
  }

  /** @returns {number} how many waiting callers were cancelled */
  cancelFlow(flowId) {
    let n = 0;
    for (const [key, w] of [...this.#waiting]) {
      if (w.flowId !== flowId) continue;
      this.#waiting.delete(key);
      w.resolve({ cancelled: true });
      n++;
    }
    for (const key of [...this.#buffered.keys()]) {
      if (key.startsWith(`${flowId}::`)) this.#buffered.delete(key);
    }
    return n;
  }
}
