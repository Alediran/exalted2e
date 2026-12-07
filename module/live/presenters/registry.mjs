// module/live/presenters/registry.mjs
const presenters = new Map();

export function registerPresenter(name, presenter) { presenters.set(name, presenter); }

export function getPresenter(name) {
  const p = presenters.get(name);
  if (!p) throw new Error(`live: unknown presenter "${name}"`);
  return p;
}

export function _resetPresenters() { presenters.clear(); }
