// Pure helpers for the charm Effects tab (no DOM, no Foundry globals).

export const EFFECT_CATEGORY_IDS = [
  "attack", "target", "defense", "damage", "health", "resources", "social", "special"
];

const OFF_VALUES = new Set(["", "0", "false", "none", "null", "undefined"]);
const isOff = v => OFF_VALUES.has(String(v ?? "").trim().toLowerCase());

/** Category of an effect id; unmapped ids fall into "special". */
export function categoryOf(map, id) {
  return map?.[id] ?? "special";
}

/**
 * An effect is active when any of its controls is on: a checked checkbox, or a
 * value that is not empty/zero/none. `offValue` is the schema default that also
 * counts as off (for example "1" for multipliers that default to 1).
 */
export function isEffectActive(controls, offValue) {
  const off = offValue === undefined ? null : String(offValue).trim();
  return (controls ?? []).some(c => {
    if (c.type === "checkbox") return !!c.checked;
    const v = String(c.value ?? "").trim();
    return !isOff(v) && v !== off;
  });
}

/** One-line summary of the set fields, for example "Accuracy +3 · Rate 1". */
export function summarizeEffect(fields, max = 3) {
  const parts = [];
  for (const f of fields ?? []) {
    const label = String(f.label ?? "").trim();
    if (f.type === "checkbox") {
      if (f.checked && label) parts.push(label);
      continue;
    }
    const v = String(f.value ?? "").trim();
    if (isOff(v)) continue;
    parts.push(label ? `${label} ${v}` : v);
  }
  return parts.length > max ? `${parts.slice(0, max).join(" · ")} …` : parts.join(" · ");
}

/** Should this effect row be visible? Search overrides the category pill. */
export function matchesFilter(effect, filter) {
  const { category = "all", query = "", activeOnly = false } = filter ?? {};
  if (activeOnly && !effect.active) return false;
  const q = String(query).trim().toLowerCase();
  if (q) return String(effect.name ?? "").toLowerCase().includes(q);
  return category === "all" || effect.category === category;
}

/** Count of enabled effects per category, plus an "all" total. */
export function categoryCounts(effects) {
  const counts = { all: 0 };
  for (const id of EFFECT_CATEGORY_IDS) counts[id] = 0;
  for (const e of effects ?? []) {
    if (!e.active) continue;
    counts.all++;
    counts[e.category] = (counts[e.category] ?? 0) + 1;
  }
  return counts;
}

export function effectKey(scope, id) {
  return `${scope}:${id}`;
}

/** "Active only" is off until the user turns it on. It also stays off when no effect is active. */
export function resolveActiveOnly(setting, anyActive) {
  return (setting ?? false) && anyActive;
}

/**
 * How an effect without a field body is laid out:
 *  - "simple": only checkboxes or numbers (a grid row, control on the right)
 *  - "list":   has an add button (a full-width row with entries below)
 *  - "field":  one text or select control (a full-width row, control fills)
 *  - "box":    everything else (has a body, or nothing to edit)
 */
export function rowKind({ hasBody, hasAdd, controls }) {
  if (hasBody) return "box";
  if (hasAdd) return "list";
  const list = controls ?? [];
  if (!list.length) return "box";
  if (list.every(c => c.type === "checkbox" || c.type === "number")) return "simple";
  if (list.length === 1) return "field";
  return "box";
}
