// module/live/ui/session-log.mjs
const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export class LiveSessionLog extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id:       "ex2e-live-log",
    classes:  ["exalted2e", "ex2e-live-log"],
    position: { width: 380, height: "auto" },
    window:   { title: "EX2E.LiveSessionLogTitle", resizable: true },
    actions:  { clearLog: LiveSessionLog.#onClear, undoEvent: LiveSessionLog.#onUndo },
  };

  static PARTS = {
    body: { template: "systems/exalted2e/templates/live/session-log.hbs" },
  };

  static #log = null;
  static #undo = null;
  static #tracker = null;
  static #canUndo = () => false;
  #unsub = null;
  #unsubTracker = null;

  /** Call once at ready with the SessionLog instance. */
  static bind(log, { tracker = null, onUndo = null, canUndo = () => false } = {}) {
    LiveSessionLog.#log = log;
    LiveSessionLog.#tracker = tracker;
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
    const entries = LiveSessionLog.#log.entries().map(e => ({
      ...e,
      time: fmt.format(new Date(e.ts)),
      undone: !!LiveSessionLog.#tracker?.isUndone(e.id),
      canUndo: !!e.undo && !LiveSessionLog.#tracker?.isUndone(e.id) && LiveSessionLog.#canUndo(e.undo),
    }));
    return { ...ctx, entries };
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    this.#unsub ??= LiveSessionLog.#log.subscribe(() => this.render());
    this.#unsubTracker ??= LiveSessionLog.#tracker?.subscribe(() => this.render()) ?? null;
  }

  _onClose(options) {
    this.#unsub?.();
    this.#unsub = null;
    this.#unsubTracker?.();
    this.#unsubTracker = null;
    super._onClose?.(options);
  }

  static #onClear() { LiveSessionLog.#log.clear(); }

  static #onUndo(event, target) {
    const id = target.dataset.eventId;
    const entry = LiveSessionLog.#log.entries().find(e => e.id === id);
    if (entry?.undo) LiveSessionLog.#undo?.({ id: entry.id, title: entry.title, undo: entry.undo });
  }
}
