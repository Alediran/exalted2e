// module/live/ui/session-log.mjs
const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export class LiveSessionLog extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id:       "ex2e-live-log",
    classes:  ["exalted2e", "ex2e-live-log"],
    position: { width: 380, height: "auto" },
    window:   { title: "EX2E.LiveSessionLogTitle", resizable: true },
    actions:  { clearLog: LiveSessionLog.#onClear },
  };

  static PARTS = {
    body: { template: "systems/exalted2e/templates/live/session-log.hbs" },
  };

  static #log = null;
  #unsub = null;

  /** Call once at ready with the SessionLog instance. */
  static bind(log) { LiveSessionLog.#log = log; }

  /** Open the panel, or close it when it is already open. */
  static toggle() {
    const open = foundry.applications.instances.get("ex2e-live-log");
    if (open) return open.close();
    return new LiveSessionLog().render({ force: true });
  }

  async _prepareContext(options) {
    const ctx = await super._prepareContext(options);
    const fmt = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    const entries = LiveSessionLog.#log.entries().map(e => ({ ...e, time: fmt.format(new Date(e.ts)) }));
    return { ...ctx, entries };
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    this.#unsub ??= LiveSessionLog.#log.subscribe(() => this.render());
  }

  _onClose(options) {
    this.#unsub?.();
    this.#unsub = null;
    super._onClose?.(options);
  }

  static #onClear() { LiveSessionLog.#log.clear(); }
}
