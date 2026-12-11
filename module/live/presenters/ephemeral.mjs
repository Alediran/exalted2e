// Turns events into a log entry plus a toast or a queued prompt modal.
// UI hosts subscribe to the queues; this module never touches the DOM.

import { logEntryFromEvent } from "../log.mjs";

/**
 * @param {{ log, toasts, modals, format: (key:string, data?:object) => string }} deps
 */
export function createEphemeralPresenter({ log, toasts, modals, format }) {
  return {
    name: "ephemeral",

    async present(event) {
      // A board update (payload.boardId = the creating event's id) changes the log entry in place, with no toast.
      const boardId = event.payload?.boardId;
      if (boardId) {
        const entry = logEntryFromEvent(event);
        const patch = { title: entry.title, lines: entry.lines, ts: entry.ts };
        if (log.update(boardId, patch)) return;
        log.push(entry);
        return;
      }
      log.push(logEntryFromEvent(event));
      if (event.prompt) {
        modals.enqueue({ id: event.prompt.id, event });
        return;
      }
      toasts.push({ id: event.id, title: event.display.title, lines: event.display.lines, icon: event.display.icon, family: event.family, event });
    },

    /** @param {{promptId:string, answeredByName?:string, cancelled?:boolean}} body */
    async closePrompt(body, { selfName = "" } = {}) {
      modals.remove(body.promptId);
      if (body.cancelled) {
        toasts.push({ id: `close-${body.promptId}`, title: format("EX2E.LivePromptCancelled"), lines: [], icon: "", family: "system" });
      } else if (body.answeredByName && body.answeredByName !== selfName) {
        toasts.push({ id: `close-${body.promptId}`, title: format("EX2E.LiveAnsweredBy", { name: body.answeredByName }), lines: [], icon: "", family: "system" });
      }
    },
  };
}
