// module/live/prompts.mjs
// The flow owner's client tracks open prompts. The first accepted answer wins.

export class PromptTracker {
  #open = new Map();

  /** @returns {Promise<{choice:string|null, answeredBy:string|null, cancelled:boolean}>} */
  open({ promptId, flowId, audience }) {
    return new Promise(resolve => {
      this.#open.set(promptId, { flowId, audience: new Set(audience), resolve });
    });
  }

  answer(promptId, userId, choice) {
    const p = this.#open.get(promptId);
    if (!p) return { accepted: false, reason: "unknown" };
    if (!p.audience.has(userId)) return { accepted: false, reason: "not-audience" };
    this.#open.delete(promptId);
    p.resolve({ choice, answeredBy: userId, cancelled: false });
    return { accepted: true, flowId: p.flowId };
  }

  /** @returns {string[]} prompt ids that were cancelled */
  cancelFlow(flowId) {
    const ids = [...this.#open].filter(([, p]) => p.flowId === flowId).map(([id]) => id);
    for (const id of ids) {
      const p = this.#open.get(id);
      this.#open.delete(id);
      p.resolve({ choice: null, answeredBy: null, cancelled: true });
    }
    return ids;
  }

  isOpen(promptId) { return this.#open.has(promptId); }
}
