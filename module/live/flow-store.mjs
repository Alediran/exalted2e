// module/live/flow-store.mjs
// In-memory flows. A flow is one attack, roll or charm use. It replaces message flags.

let _n = 0;
const defaultId = () =>
  globalThis.foundry?.utils?.randomID?.(16) ?? `flow-${Date.now().toString(36)}-${(++_n).toString(36)}`;

export class FlowStore {
  #flows = new Map();
  #idFn;
  #cancelHandlers = new Set();

  constructor({ idFn = defaultId } = {}) { this.#idFn = idFn; }

  get size() { return this.#flows.size; }

  create({ ownerUserId, family = "system", id } = {}) {
    const flow = { id: id ?? this.#idFn(), ownerUserId, family, status: "open", state: {} };
    this.#flows.set(flow.id, flow);
    return flow;
  }

  get(id) { return this.#flows.get(id) ?? null; }

  update(id, patch) {
    const flow = this.#flows.get(id);
    if (!flow || flow.status !== "open") return null;
    Object.assign(flow.state, patch);
    return flow;
  }

  end(id) { return this.#flows.delete(id); }

  cancel(id, reason = "cancelled") {
    const flow = this.#flows.get(id);
    if (!flow || flow.status !== "open") return false;
    flow.status = "cancelled";
    flow.reason = reason;
    this.#flows.delete(id);
    for (const h of this.#cancelHandlers) h(flow);
    return true;
  }

  /** @returns {string[]} ids that were cancelled */
  cancelByOwner(userId, reason = "owner-left") {
    const ids = [...this.#flows.values()].filter(f => f.ownerUserId === userId).map(f => f.id);
    for (const id of ids) this.cancel(id, reason);
    return ids;
  }

  onCancel(fn) {
    this.#cancelHandlers.add(fn);
    return () => this.#cancelHandlers.delete(fn);
  }
}
