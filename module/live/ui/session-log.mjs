// module/live/ui/session-log.mjs
import { ex2eConfirm } from "../../apps/ex2e-dialog.mjs";
import { familiesOf, filterEntries, resolveFilter, entryIcon } from "../log-filter.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export class LiveSessionLog extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id:       "ex2e-live-log",
    classes:  ["exalted2e", "ex2e-live-log"],
    position: { width: 380, height: "auto" },
    window:   { title: "EX2E.LiveSessionLogTitle", resizable: true },
    actions:  { clearLog: LiveSessionLog.#onClear, setFilter: LiveSessionLog.#onSetFilter, undoEvent: LiveSessionLog.#onUndo, homingEvent: LiveSessionLog.#onHoming },
  };

  static PARTS = {
    body: { template: "systems/exalted2e/templates/live/session-log.hbs" },
  };

  static #log = null;
  static #undo = null;
  static #tracker = null;
  static #lockTracker = null;
  static #canUndo = () => false;
  static #homing = null;
  static #homingTracker = null;
  static #canHoming = () => false;
  #unsubHoming = null;
  #filter = "all";
  #unsub = null;
  #unsubTracker = null;
  #unsubLock = null;

  /** Call once at ready with the SessionLog instance. */
  static bind(log, { tracker = null, lockTracker = null, onUndo = null, canUndo = () => false, homingTracker = null, onHoming = null, canHoming = () => false } = {}) {
    LiveSessionLog.#homingTracker = homingTracker;
    LiveSessionLog.#homing = onHoming;
    LiveSessionLog.#canHoming = canHoming;
    LiveSessionLog.#log = log;
    LiveSessionLog.#tracker = tracker;
    LiveSessionLog.#lockTracker = lockTracker;
    LiveSessionLog.#undo = onUndo;
    LiveSessionLog.#canUndo = canUndo;
  }

  /** Open the panel, or close it when it is already open. */
  static toggle() {
    const open = foundry.applications.instances.get("ex2e-live-log");
    if (open) return open.close();
    return new LiveSessionLog().render({ force: true });
  }

  async _prepareContext(options) {
    const ctx = await super._prepareContext(options);
    const fmt = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    const all = LiveSessionLog.#log.entries();
    this.#filter = resolveFilter(all, this.#filter);
    const families = familiesOf(all).map(id => {
      const key = `EX2E.LiveLogFamily.${id}`;
      return { id, label: game.i18n.has(key) ? game.i18n.localize(key) : id };
    });
    const entries = filterEntries(all, this.#filter).map(e => ({
      ...e,
      iconClass: entryIcon(e),
      time: fmt.format(new Date(e.ts)),
      undone: !!LiveSessionLog.#tracker?.isUndone(e.id),
      canUndo: !!e.undo && !LiveSessionLog.#tracker?.isUndone(e.id) && !LiveSessionLog.#lockTracker?.isUndone(e.id) && LiveSessionLog.#canUndo(e.undo),
      homingUsed: !!e.homing && !!LiveSessionLog.#homingTracker?.isUndone(e.id),
      canHoming: !!e.homing && !LiveSessionLog.#homingTracker?.isUndone(e.id) && LiveSessionLog.#canHoming(e),
    }));
    return { ...ctx, entries, families, filter: this.#filter };
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    this.#unsub ??= LiveSessionLog.#log.subscribe(() => this.render());
    this.#unsubTracker ??= LiveSessionLog.#tracker?.subscribe(() => this.render()) ?? null;
    this.#unsubHoming ??= LiveSessionLog.#homingTracker?.subscribe(() => this.render()) ?? null;
    this.#unsubLock ??= LiveSessionLog.#lockTracker?.subscribe(() => this.render()) ?? null;
  }

  _onClose(options) {
    this.#unsub?.();
    this.#unsub = null;
    this.#unsubTracker?.();
    this.#unsubTracker = null;
    this.#unsubHoming?.();
    this.#unsubHoming = null;
    this.#unsubLock?.();
    this.#unsubLock = null;
    super._onClose?.(options);
  }

  static async #onClear() {
    const ok = await ex2eConfirm({
      title: game.i18n.localize("EX2E.LiveSessionLogClearConfirmTitle"),
      body:  `<p>${game.i18n.localize("EX2E.LiveSessionLogClearConfirmBody")}</p>`,
      danger: true,
    });
    if (ok === true) LiveSessionLog.#log.clear();
  }

  static #onSetFilter(event, target) {
    this.#filter = target.dataset.family || "all";
    this.render();
  }

  static #onHoming(event, target) {
    const id = target.dataset.eventId;
    const entry = LiveSessionLog.#log.entries().find(e => e.id === id);
    if (entry?.homing) LiveSessionLog.#homing?.({ id: entry.id, title: entry.title, homing: entry.homing });
  }

  static #onUndo(event, target) {
    const id = target.dataset.eventId;
    const entry = LiveSessionLog.#log.entries().find(e => e.id === id);
    if (entry?.undo) LiveSessionLog.#undo?.({ id: entry.id, title: entry.title, undo: entry.undo });
  }
}
