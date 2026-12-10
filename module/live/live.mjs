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
import { setAttackEphemeralReady } from "./attack-support.mjs";
import { UndoTracker } from "./undo-tracker.mjs";
import { FlowLock } from "./flow-lock.mjs";
import { undoEvent, canUndo } from "./undo.mjs";
import { fireHoming, canHoming } from "./homing.mjs";
import { createHomingClaims } from "./homing-claim.mjs";
import { recordClaim, clearClaim, handleUserLeft } from "./disconnect-wire.mjs";

export const LIVE_SETTING = "ephemeralUi";

export const flows = new FlowStore();
export const log    = new SessionLog();
export const toasts = new ToastQueue();
export const modals = new ModalQueue();
export const undone = new UndoTracker();
// Which missed attacks already used their homing re-attack. Same tracker class as undo.
export const homingUsed = new UndoTracker();
// Third Excellency activations whose attack flow reached damage. Their Undo button is gone.
export const flowLock = new FlowLock();
// Flow owner side: flowId -> fn({ step, eventId }) called when a Third Excellency of that flow is undone.
const flowUndoListeners = new Map();
export { bus };

let transport = null;
// Single-fire guard for Homing: the active GM decides which click wins. Built in wireLive.
let homingClaims = null;

// ── Steps: work that must run on the client of whoever answered a prompt ────
export const steps = new Map();
const claims = new Map();

/** Register a step handler. fn({ event, choice }) returns a JSON-safe value, or null. */
export function registerStep(key, fn) { steps.set(key, fn); }

/** Run a step on this client now (no prompt). Used when the flow owner can do the write itself. */
export async function runStepLocal(key, stepInput) {
  const fn = steps.get(key);
  if (!fn) throw new Error(`unknown live step: ${key}`);
  return fn({ event: { payload: { stepInput }, prompt: { step: key } }, choice: "local" });
}

/** Owner side. Wait for the result of a step another client runs. */
export function awaitResult(flowId, step, opts) { return transport.awaitResult(flowId, step, opts); }

async function runClaim(promptId) {
  const claim = claims.get(promptId);
  claims.delete(promptId);
  if (!claim) return;
  const key = claim.event.prompt?.step;
  let value = null;
  let error = null;
  try {
    const fn = key ? steps.get(key) : null;
    if (fn) value = await fn({ event: claim.event, choice: claim.choice }) ?? null;
  } catch (err) {
    console.error("exalted2e | live step failed", key, err);
    error = String(err?.message ?? err);
  }
  if (key) transport.sendResult(claim.event.ownerId, claim.event.flowId, key, { value, error });
}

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

/** User ids of every connected user. */
export function audienceAll() {
  return resolveAudience(game.users.contents, () => true);
}

/** User ids of the connected GMs. */
export function audienceGMs() {
  return resolveAudience(game.users.contents, () => false);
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

/** Owner side. Close only the open prompts of a flow. The flow itself keeps running. */
export function cancelPrompt(flowId) {
  return transport?.cancelPrompts(flowId) ?? [];
}

/** Owner side. Watch undo events of a flow's Third Excellency. @returns {() => void} unsubscribe */
export function onFlowUndo(flowId, fn) {
  flowUndoListeners.set(flowId, fn);
  return () => { if (flowUndoListeners.get(flowId) === fn) flowUndoListeners.delete(flowId); };
}

export function cancelFlow(flowId) {
  flows.cancel(flowId);
  return transport?.cancelFlow(flowId) ?? [];
}

/** Test helper: cancel open prompts and empty every queue. */
export function resetForTests() {
  let cur;
  while ((cur = modals.current())) { cancelFlow(cur.event.flowId); modals.remove(cur.id); }
  toasts.clear(); log.clear(); undone.clear(); homingUsed.clear(); homingClaims?.reset(); flowLock.clear(); flowUndoListeners.clear();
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

  homingClaims = createHomingClaims({
    selfId: game.user.id,
    activeGM: () => game.users.activeGM,
    emit: (msg, opts) => game.socket.emit("system.exalted2e", msg, opts),
  });
  game.socket.on("system.exalted2e", msg => homingClaims.receive(msg));

  bus.on("*", async event => {
    if (event.type === "live.close") {
      recordClaim(game.exalted2e.live, event);
      await ephemeral.closePrompt(
        { promptId: event.promptId, cancelled: event.cancelled, answeredByName: game.users.get(event.answeredBy)?.name },
        { selfName: game.user.name });
      if (event.answeredBy === game.user.id) await runClaim(event.promptId);
      else claims.delete(event.promptId);
    } else if (event.type === "undo.done") {
      undone.mark(event.payload?.eventId);
      const undoneFlow = event.payload?.flow;
      if (undoneFlow?.flowId) flowUndoListeners.get(undoneFlow.flowId)?.({ step: undoneFlow.step, eventId: event.payload.eventId });
      if (isEnabled()) await ephemeral.present(event);
    } else if (event.type === "flow.lock") {
      flowLock.lock(event.payload?.flowId);
    } else if (event.type === "homing.done") {
      homingUsed.mark(event.payload?.eventId);
      if (isEnabled()) await ephemeral.present(event);
    } else if (isEnabled()) {
      flowLock.track(event);
      await ephemeral.present(event);
    }
  });

  const doUndo = entry => undoEvent(entry, { live: game.exalted2e.live });
  const doHoming = entry => fireHoming(entry, { live: game.exalted2e.live });
  const canHome = entry => canHoming(entry, { user: game.user, actors: game.actors, tracker: homingUsed });
  LiveSessionLog.bind(log, { tracker: undone, lockTracker: flowLock, onUndo: doUndo, canUndo, homingTracker: homingUsed, onHoming: doHoming, canHoming: canHome });
  new ToastHost({
    queue: toasts, onOpen: () => LiveSessionLog.toggle(), onUndo: doUndo, canUndo, tracker: undone, lockTracker: flowLock,
    homingTracker: homingUsed, onHoming: doHoming, canHoming: canHome,
  }).mount();
  new ModalHost({
    queue: modals,
    onChoice: (promptId, choice, event) => {
      claims.set(promptId, { event, choice });
      return answerPrompt(promptId, choice, event.ownerId);
    },
  }).mount();

  game.exalted2e.live = {
    handleUserLeft: user => handleUserLeft(game.exalted2e.live, user),
    clearClaim,
    isEnabled, emit, ask, answerPrompt, cancelFlow, cancelPrompt, onFlowUndo, audienceForActors, audienceAll, audienceGMs, resetForTests,
    registerStep, runStepLocal, awaitResult, steps,
    setAttackReady: setAttackEphemeralReady,
    openLog: () => LiveSessionLog.toggle(),
    flows, bus, log, toasts, modals, undone, homingUsed, homingClaims, flowLock,
    undo: entry => undoEvent(entry, { live: game.exalted2e.live }),
    homing: entry => fireHoming(entry, { live: game.exalted2e.live }),
  };

  Hooks.on("userConnected", (user, connected) => {
    if (!connected) handleUserLeft(game.exalted2e.live, user);
  });
}
