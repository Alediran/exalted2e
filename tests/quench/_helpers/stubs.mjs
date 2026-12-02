// tests/quench/_helpers/stubs.mjs
// Small stubs shared by the charm activation and item lifecycle batches.
// Every stub restores the original through cleanupOnAfter, so sweep() undoes it.

import { cleanupOnAfter, register } from "./cleanup.mjs";

/**
 * Replace ui.notifications[level] and record each call's arguments.
 * @param {"warn"|"error"|"info"} level
 * @returns {Array<any[]>} the live call list
 */
export function stubNotify(level) {
  const calls = [];
  const orig = ui.notifications[level];
  ui.notifications[level] = (...args) => { calls.push(args); };
  cleanupOnAfter(() => { ui.notifications[level] = orig; });
  return calls;
}

/**
 * Replace foundry.applications.api.DialogV2[method] (prompt, wait, confirm, alert)
 * with a queue stub. Each call shifts the next answer and records the config.
 * An empty queue throws, so an unexpected dialog fails the test loudly.
 * @param {"prompt"|"wait"|"confirm"|"alert"} method
 * @param {any[]} answers
 * @returns {{ calls: object[], queue: any[] }}
 */
export function stubDialogV2(method, answers = []) {
  const queue = [...answers];
  const calls = [];
  const DialogV2 = foundry.applications.api.DialogV2;
  const orig = DialogV2[method];
  cleanupOnAfter(() => { DialogV2[method] = orig; });
  DialogV2[method] = async (config) => {
    calls.push(config);
    if (queue.length === 0) {
      throw new Error(`stubDialogV2(${method}): queue exhausted, production opened more dialogs than the test queued.`);
    }
    return queue.shift();
  };
  return { calls, queue };
}

/**
 * Make activateCharm / hooks find `folder` as the Circle folder
 * (`game.folders.find(f => f.flags.exalted2e.theCircle === true)`), even when
 * the world already has another Circle folder. Pass `null` to make the lookup
 * find no Circle folder at all. Other game.folders.find calls pass through.
 */
export function stubCircleFolder(folder) {
  const proto = Object.getPrototypeOf(game.folders);
  const realFind = proto.find;
  const probe = { id: "__probe__", flags: { exalted2e: { theCircle: true } } };
  game.folders.find = function (pred) {
    let isCircleLookup = false;
    try { isCircleLookup = !!pred(probe); } catch { isCircleLookup = false; }
    if (isCircleLookup) return folder ?? undefined;
    return realFind.call(game.folders, pred);
  };
  cleanupOnAfter(() => { delete game.folders.find; });
}

/** Create a Circle folder (Actor folder flagged theCircle) and register it for cleanup. */
export async function createCircleFolder(name = "Quench Circle") {
  const folder = await Folder.create({
    name, type: "Actor", flags: { exalted2e: { theCircle: true } }
  });
  register(folder);
  stubCircleFolder(folder);
  return folder;
}

/** Set `ae.disabled`-style helper: create a plain ActiveEffect on an actor. */
export async function createFlagEffect(actor, name, flags = {}, extra = {}) {
  const [ae] = await actor.createEmbeddedDocuments("ActiveEffect", [{
    name, transfer: false, flags: { exalted2e: flags }, ...extra
  }]);
  return ae;
}
