// module/live/flow-lock.mjs
// Which Third Excellency activations can no longer be undone, because their attack flow reached damage.
// Same shape as UndoTracker (isUndone(eventId)), so the UI can ask it the same way.
// Each client tracks the activation events it sees, and locks them all when "flow.lock" arrives.

import { UndoTracker } from "./undo-tracker.mjs";

export class FlowLock extends UndoTracker {
  #byFlow = new Map();
  #locked = new Set();

  /** Call for every event this client receives. Only a charm activation with a flow is kept. */
  track(event) {
    const flowId = event?.payload?.undo?.flow?.flowId;
    if (!flowId || !event.id) return;
    if (this.#locked.has(flowId)) { this.mark(event.id); return; }
    const ids = this.#byFlow.get(flowId) ?? [];
    ids.push(event.id);
    this.#byFlow.set(flowId, ids);
  }

  /** Lock a flow: every activation seen so far, and any that arrives later. */
  lock(flowId) {
    if (!flowId) return;
    this.#locked.add(flowId);
    for (const id of this.#byFlow.get(flowId) ?? []) this.mark(id);
    this.#byFlow.delete(flowId);
  }

  clear() {
    this.#byFlow.clear();
    this.#locked.clear();
    super.clear();
  }
}
