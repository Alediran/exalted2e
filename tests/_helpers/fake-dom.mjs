// Minimal duck-typed DOM stand-ins for exercising dialog _onRender/action
// handlers under Vitest (node environment, no jsdom).
export function fakeEl(props = {}) {
  const listeners = {};
  return {
    value: "", max: undefined, textContent: "", checked: false, hidden: false,
    dataset: {}, style: {}, children: [],
    classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
      toggle(c, f) { (f ?? !this._s.has(c)) ? this._s.add(c) : this._s.delete(c); }, contains(c) { return this._s.has(c); } },
    addEventListener(type, fn) { (listeners[type] ??= []).push(fn); },
    fire(type, ev = {}) { (listeners[type] ?? []).forEach(fn => fn({ target: this, currentTarget: this, ...ev })); },
    listeners,
    ...props,
  };
}

/** Root element whose querySelector/querySelectorAll resolve from a selector map. */
export function fakeRoot(map = {}, allMap = {}) {
  return {
    querySelector: sel => map[sel] ?? null,
    querySelectorAll: sel => allMap[sel] ?? [],
  };
}

/** Install a FormDataExtended mock returning `data`; returns restore(). */
export function mockFormData(data) {
  const ux = foundry.applications.ux;
  const prev = ux?.FormDataExtended;
  foundry.applications.ux = { ...(ux ?? {}), FormDataExtended: class { constructor() { this.object = data; } } };
  return () => { foundry.applications.ux = ux; if (prev && ux) ux.FormDataExtended = prev; };
}
