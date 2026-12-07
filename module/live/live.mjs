// Facade for the ephemeral UI. Pipelines call emit()/ask(). Exposed as game.exalted2e.live.

import { bus } from "./bus.mjs";
import { buildEvent } from "./events.mjs";
import { resolveAudience } from "./audience.mjs";
import { FlowStore } from "./flow-store.mjs";
import { LiveTransport } from "./transport.mjs";
import { registerPresenter, getPresenter } from "./presenters/registry.mjs";
import { chatCardPresenter } from "./presenters/chat-card.mjs";
import { SessionLog } from "./log.mjs";
import { ToastQueue } from "./toast-queue.mjs";
import { ModalQueue } from "./modal-queue.mjs";
import { createEphemeralPresenter } from "./presenters/ephemeral.mjs";
import { ToastHost } from "./ui/toast-host.mjs";
import { ModalHost } from "./ui/modal-host.mjs";
import { LiveSessionLog } from "./ui/session-log.mjs";

export const LIVE_SETTING = "ephemeralUi";

export const flows = new FlowStore();
export const log    = new SessionLog();
export const toasts = new ToastQueue();
export const modals = new ModalQueue();
export { bus };

let transport = null;

// Pass-through must exist before wireLive so emit() works with the setting off.
registerPresenter("chat-card", chatCardPresenter);

export function isEnabled() {
  try { return game.settings.get("exalted2e", LIVE_SETTING) === true; }
  catch { return false; }
}

/** User ids for the owners of `actors` plus all GMs. */
export function audienceForActors(actors, opts) {
  const list = (actors ?? []).filter(Boolean);
  return resolveAudience(game.users.contents, u => list.some(a => a.testUserPermission?.(u, "OWNER")), opts);
}

/**
 * Show a result. Off: run the legacy chat-card code. On: send an event to its audience.
 * @param {object} fields  event fields (see buildEvent). `ownerId` defaults to this user.
 * @param {{ legacy?: () => any }} [opts]
 * @returns {Promise<object|null>} the event, or null when the setting is off
 */
export async function emit(fields, { legacy } = {}) {
  if (!isEnabled()) {
    await getPresenter("chat-card").present(null, { legacy });
    return null;
  }
  const event = buildEvent({ ownerId: game.user.id, ...fields });
  await transport.publish(event);
  return event;
}

/** Owner side. Show a prompt and wait for the first answer. Requires the setting on. */
export async function ask(fields) {
  if (!isEnabled()) throw new Error("live.ask needs the ephemeral UI to be enabled");
  const event = buildEvent({ ownerId: game.user.id, ...fields });
  return transport.ask(event);
}

/** Responder side. Used by the prompt modal. */
export function answerPrompt(promptId, choice, ownerId) {
  return transport.answer(promptId, choice, ownerId);
}

export function cancelFlow(flowId) {
  flows.cancel(flowId);
  return transport?.cancelFlow(flowId) ?? [];
}

/** Test helper: cancel open prompts and empty every queue. */
export function resetForTests() {
  let cur;
  while ((cur = modals.current())) { cancelFlow(cur.event.flowId); modals.remove(cur.id); }
  toasts.clear(); log.clear();
}

/** Called once from the ready hook. */
export function wireLive() {
  const ephemeral = createEphemeralPresenter({
    log, toasts, modals,
    format: (key, data) => data ? game.i18n.format(key, data) : game.i18n.localize(key),
  });
  registerPresenter("chat-card", chatCardPresenter);
  registerPresenter("ephemeral", ephemeral);

  transport = new LiveTransport({
    socket: game.socket,
    selfId: game.user.id,
    onEvent: event => bus.emit(event),
    onClose: body => bus.emit({ type: "live.close", ...body }),
  });
  transport.listen();

  bus.on("*", async event => {
    if (event.type === "live.close") {
      await ephemeral.closePrompt(
        { promptId: event.promptId, cancelled: event.cancelled, answeredByName: game.users.get(event.answeredBy)?.name },
        { selfName: game.user.name });
    } else if (isEnabled()) {
      await ephemeral.present(event);
    }
  });

  LiveSessionLog.bind(log);
  new ToastHost({ queue: toasts, onOpen: () => LiveSessionLog.toggle() }).mount();
  new ModalHost({
    queue: modals,
    onChoice: (promptId, choice, event) => answerPrompt(promptId, choice, event.ownerId),
  }).mount();

  game.exalted2e.live = {
    isEnabled, emit, ask, answerPrompt, cancelFlow, audienceForActors, resetForTests,
    openLog: () => LiveSessionLog.toggle(),
    flows, bus, log, toasts, modals,
  };
}
