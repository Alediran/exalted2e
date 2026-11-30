// module/helpers/card-state.mjs
// Card state that survives a re-render. A button that must stay "done" after
// a click carries data-card-state="<key>". The click handler calls
// setCardState(message, key). The render hook calls applyCardState() on every
// render, so the state comes from the message flags, not from the DOM.
// Players who cannot update the message send the change to the GM through
// the system socket ("setCardState" action in module/exalted2e.mjs).

import { isPendingFresh } from "./gm-roll-pool.mjs";

const SEGMENT = /^[A-Za-z0-9_-]{1,64}$/;
const FORBIDDEN = new Set(["__proto__", "prototype", "constructor"]);

export function isValidCardStateKey(key) {
  if (typeof key !== "string" || !key) return false;
  const parts = key.split(".");
  if (parts.length > 2) return false;
  return parts.every(p => SEGMENT.test(p) && !FORBIDDEN.has(p));
}

export function isValidCardStateValue(value) {
  if (typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value === "string") return value.length <= 200;
  return false;
}

export function cardStateUpdatePath(key) {
  if (!isValidCardStateKey(key)) throw new Error(`exalted2e | invalid card state key: ${key}`);
  return `flags.exalted2e.cardState.${key}`;
}

export function getCardState(message, key) {
  if (!isValidCardStateKey(key)) return undefined;
  return foundry.utils.getProperty(message, cardStateUpdatePath(key));
}

/**
 * Id to use for an actor in card state keys, GM pool rows and card records.
 * An unlinked token has a synthetic actor whose `id` is the base actor id, so
 * two tokens of one base actor would share a key. For that case use the token
 * id. A world actor and a linked token actor keep `actor.id`, so keys on old
 * cards still match. Both ids are 16 letters or digits, so they pass
 * isValidCardStateKey.
 * @param {Actor|null|undefined} actor
 * @returns {string}
 */
export function cardActorKeyId(actor) {
  if (!actor) return "";
  if (actor.isToken && actor.token?.id) return actor.token.id;
  return actor.id ?? "";
}

/**
 * Find the actor behind a card key id: a world actor first, then an unlinked
 * token actor (viewed scene first, then every scene).
 * @param {string} id
 * @param {object} [g=globalThis.game]  injected so Vitest can pass a fake game
 * @returns {Actor|null}
 */
export function resolveCardActor(id, g = globalThis.game) {
  if (!id || typeof id !== "string") return null;
  const world = g?.actors?.get?.(id);
  if (world) return world;
  const scenes = [g?.canvas?.scene, ...(g?.scenes?.contents ?? [])].filter(Boolean);
  for (const scene of scenes) {
    const actor = scene.tokens?.get?.(id)?.actor;
    if (actor) return actor;
  }
  return null;
}

/**
 * Decide if a user may set a card state key on a message.
 * Keys that start with `resisted` or `exhaustion` carry an actor id as the
 * second segment, and the user must own that actor.
 * @param {object}   opts
 * @param {string}   opts.key
 * @param {boolean}  opts.userCanSeeMessage
 * @param {(actorId: string) => boolean} opts.ownsActor
 */
export function canUserSetCardState({ key, userCanSeeMessage, ownsActor }) {
  if (!userCanSeeMessage) return false;
  const [first, second] = String(key).split(".");
  if (first === "resisted" || first === "exhaustion") {
    return !!second && !!ownsActor?.(second);
  }
  return true;
}

/**
 * Store a card state value on the message. Owners write it directly. Other
 * users ask the active GM through the socket.
 * @returns {Promise<boolean|"socket">} true when the write ran, "socket" when it
 *   was sent to the GM (the flag lands later), false when nobody could take it.
 */
export async function setCardState(message, key, value = true) {
  const path = cardStateUpdatePath(key);
  if (!isValidCardStateValue(value)) throw new Error(`exalted2e | invalid card state value for ${key}`);
  if (message.canUserModify(game.user, "update")) {
    await message.update({ [path]: value });
    return true;
  }
  const gm = game.users.activeGM;
  if (!gm) {
    ui.notifications.warn(game.i18n.localize("EX2E.CardStateNoGM"));
    return false;
  }
  game.socket.emit("system.exalted2e", {
    action: "setCardState", messageId: message.id, key, value, targetGmId: gm.id,
    userId: game.user.id,
  });
  return "socket";
}

/** True when `user` can see `message`: whispers reach only their list, the author and GMs. */
function _messageVisibleTo(message, user) {
  const whisper = message.whisper ?? [];
  if (!whisper.length) return true;
  if (user.isGM) return true;
  const authorId = message.author?.id ?? message.author ?? message.user?.id;
  return whisper.includes(user.id) || authorId === user.id;
}

/** GM side of the socket action. Validates everything again. */
export async function handleSetCardStateRequest({ messageId, key, value, userId }) {
  if (!isValidCardStateKey(key) || !isValidCardStateValue(value)) return;
  const user = game.users.get(userId);
  if (!user) return;
  const message = game.messages.get(messageId);
  if (!message) return;
  const allowed = canUserSetCardState({
    key,
    userCanSeeMessage: _messageVisibleTo(message, user),
    ownsActor: id => !!resolveCardActor(id)?.testUserPermission(user, "OWNER"),
  });
  if (!allowed) return;
  await message.update({ [cardStateUpdatePath(key)]: value });
}

/** Mark every [data-card-state] element whose state is set as done. */
export function applyCardState(message, root) {
  root?.querySelectorAll?.("[data-card-state]").forEach(el => {
    if (!getCardState(message, el.dataset.cardState)) return;
    _inFlight.delete(cardActionKey(message.id, el.dataset.cardState));
    el.disabled = true;
    el.classList.add("ex2e-btn--done");
    const label = el.dataset.doneLabel;
    if (label) {
      const icon = el.querySelector("i");
      el.textContent = ` ${label}`;
      if (icon) el.prepend(icon);
    }
  });
}

// ── In-flight guard ─────────────────────────────────────────────────────────
// Stops a double click from running a card action twice while the first run
// is still awaiting (the card state is only written when the action ends).
// Map of "<messageId>:<key>" to the start time. An entry kept after the action
// ends (keepUntilSet) blocks a second run until the flag lands or it expires.
const _inFlight = new Map();
const IN_FLIGHT_TTL_MS = 10000;

export function cardActionKey(messageId, key) {
  return `${messageId}:${key}`;
}

/** @returns {boolean} false when the action is running or its state is already set. */
export function beginCardAction(message, key) {
  const k = cardActionKey(message.id, key);
  if (isPendingFresh(_inFlight.get(k), Date.now(), IN_FLIGHT_TTL_MS) || getCardState(message, key)) return false;
  _inFlight.set(k, Date.now());
  return true;
}

/**
 * Release the in-flight entry. With keepUntilSet the entry stays (until the
 * flag is applied or 10 seconds pass), for a state change sent through the socket.
 */
export function endCardAction(message, key, { keepUntilSet = false } = {}) {
  if (keepUntilSet) return;
  _inFlight.delete(cardActionKey(message.id, key));
}
