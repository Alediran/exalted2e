// module/live/transport.mjs
// Socket layer for the ephemeral UI. Takes the socket as an argument so Vitest can fake it.
// Messages use the existing system channel with { action: "live", kind }.
// Trust model: this is a trusted-table system. Answers carry the sender's user id and are
// not authenticated beyond Foundry's own socket. The audience check blocks stray answers.

import { PromptTracker } from "./prompts.mjs";
import { ResultTracker } from "./result-tracker.mjs";

export const SOCKET_NAME = "system.exalted2e";
export const LIVE_ACTION = "live";

export class LiveTransport {
  #socket; #selfId; #onEvent; #onClose; #prompts; #results;

  /**
   * @param {{ socket: {on:Function, emit:Function}, selfId: string,
   *           onEvent: (event) => any, onClose: (body) => any, prompts?: PromptTracker }} deps
   */
  constructor({ socket, selfId, onEvent, onClose, prompts = new PromptTracker(), results = new ResultTracker() }) {
    this.#socket = socket;
    this.#selfId = selfId;
    this.#onEvent = onEvent;
    this.#onClose = onClose;
    this.#prompts = prompts;
    this.#results = results;
  }

  get prompts() { return this.#prompts; }

  listen() { this.#socket.on(SOCKET_NAME, msg => this.#receive(msg)); }

  #sendTo(userIds, body) {
    const recipients = [...new Set(userIds)].filter(id => id && id !== this.#selfId);
    if (!recipients.length) return;
    this.#socket.emit(SOCKET_NAME, { action: LIVE_ACTION, ...body }, { recipients });
  }

  /** Send an event to its audience. The sender shows it locally when it is in the audience. */
  async publish(event) {
    this.#sendTo(event.audience, { kind: "event", event });
    if (event.audience.includes(this.#selfId)) await this.#onEvent(event);
  }

  /** Owner side. Publish a prompt and wait for the first answer or a cancel. */
  async ask(event) {
    if (!event.prompt) throw new Error("ask: the event has no prompt");
    const pending = this.#prompts.open({ promptId: event.prompt.id, flowId: event.flowId, audience: event.audience });
    await this.publish(event);
    const result = await pending;
    const body = { kind: "close", promptId: event.prompt.id, flowId: event.flowId, answeredBy: result.answeredBy, cancelled: result.cancelled };
    this.#sendTo(event.audience, body);
    if (event.audience.includes(this.#selfId)) await this.#onClose(body);
    return result;
  }

  /** Responder side. Answer locally when we own the flow, else send to the owner. */
  answer(promptId, choice, ownerId) {
    if (ownerId === this.#selfId) return this.#prompts.answer(promptId, this.#selfId, choice);
    this.#sendTo([ownerId], { kind: "answer", promptId, choice, userId: this.#selfId });
    return { accepted: null, reason: "sent" };
  }

  /** Responder side. Send the result of a step to the flow owner (or deliver it locally). */
  sendResult(ownerId, flowId, step, payload) {
    if (ownerId === this.#selfId) { this.#results.deliver(flowId, step, payload); return; }
    this.#sendTo([ownerId], { kind: "result", flowId, step, payload, userId: this.#selfId });
  }

  /** Owner side. Wait for the result of a step that another client runs. */
  awaitResult(flowId, step, opts) { return this.#results.await(flowId, step, opts); }

  /** Close the open prompts of a flow and nothing else. The flow keeps running; its ask() returns cancelled. */
  cancelPrompts(flowId) { return this.#prompts.cancelFlow(flowId); }

  cancelFlow(flowId) {
    this.#results.cancelFlow(flowId);
    return this.#prompts.cancelFlow(flowId);
  }

  async #receive(msg) {
    if (msg?.action !== LIVE_ACTION) return;
    if (msg.kind === "event") {
      if (msg.event?.audience?.includes(this.#selfId)) await this.#onEvent(msg.event);
    } else if (msg.kind === "close") {
      await this.#onClose(msg);
    } else if (msg.kind === "answer") {
      this.#prompts.answer(msg.promptId, msg.userId, msg.choice);
    } else if (msg.kind === "result") {
      this.#results.deliver(msg.flowId, msg.step, msg.payload);
    }
  }
}
