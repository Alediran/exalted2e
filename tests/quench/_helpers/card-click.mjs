// tests/quench/_helpers/card-click.mjs
// Shared helpers for the chat-card click-handler batches (chat-cards/click-*.mjs).
// A card is rendered with message.renderHTML(), which fires renderChatMessageHTML, so the
// production click listeners are attached. The returned element is detached from the DOM;
// button.click() still reaches the listeners.
import { cleanupOnAfter } from "./cleanup.mjs";
import { waitFor } from "./wait.mjs";

/** Render the CURRENT state of a message and return the element (listeners attached). */
export async function renderCard(message) {
  return game.messages.get(message.id).renderHTML();
}

/** Render the card, return [el, button] for `selector` (button may be null). */
export async function cardButton(message, selector) {
  const el = await renderCard(message);
  return [el, el.querySelector(selector)];
}

/**
 * Replace ui.notifications[kind] with a recorder for the rest of the test.
 * Returns the array of recorded first arguments.
 */
export function captureNotify(kind = "warn") {
  const orig  = ui.notifications[kind];
  const calls = [];
  ui.notifications[kind] = (msg) => { calls.push(msg); };
  cleanupOnAfter(() => { ui.notifications[kind] = orig; });
  return calls;
}

/** Make `actor` look like it is not owned by the current user (GM owns everything). */
export function denyOwnership(actor) {
  actor.testUserPermission = () => false;
  Object.defineProperty(actor, "isOwner", { get: () => false, configurable: true });
  cleanupOnAfter(() => { delete actor.testUserPermission; delete actor.isOwner; });
}

/**
 * Pin every ExaltedRoll#evaluate to fixed dice faces. Returns a real ExaltedRollResult,
 * so toMessage works (it needs a foundryRoll).
 */
export async function stubExaltedFaces(faces) {
  const { ExaltedRoll, ExaltedRollResult } = await import("../../../module/rolls/exalted-roll.mjs");
  const orig  = ExaltedRoll.prototype.evaluate;
  const calls = [];
  ExaltedRoll.prototype.evaluate = async function () {
    calls.push({ pool: this.pool });
    const foundryRoll = await new Roll("1d1").evaluate();
    return new ExaltedRollResult(faces, { pool: faces.length, flavor: this.flavor, foundryRoll });
  };
  cleanupOnAfter(() => { ExaltedRoll.prototype.evaluate = orig; });
  return calls;
}

/** Pin every plain `Roll#evaluate` of "<n>d10" to n dice that all show `face`. */
export function stubRollFaces(face) {
  const orig = Roll.prototype.evaluate;
  Roll.prototype.evaluate = async function () {
    const n = parseInt(String(this._formula ?? this.formula), 10) || 0;
    this.terms = [{ results: Array.from({ length: n }, () => ({ result: face, active: true })) }];
    return this;
  };
  cleanupOnAfter(() => { Roll.prototype.evaluate = orig; });
}

/** Override game.settings.get for the given exalted2e keys. */
export function overrideSettings(map) {
  const orig = game.settings.get;
  game.settings.get = (sys, key) =>
    (sys === "exalted2e" && key in map) ? map[key] : orig.call(game.settings, sys, key);
  cleanupOnAfter(() => { game.settings.get = orig; });
}

/** Wait until the message flag path returns a truthy value; returns it. */
export function waitForFlag(message, path, opts) {
  return waitFor(() => foundry.utils.getProperty(game.messages.get(message.id)?.flags?.exalted2e ?? {}, path), opts);
}
