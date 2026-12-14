// Pure helpers for the shared dialog base. No Foundry globals, so Vitest can load this.

const VARIANT_CLASS = {
  primary: "ex2e-btn ex2e-btn--primary",
  danger:  "ex2e-btn ex2e-btn--danger",
  ghost:   "ex2e-btn ex2e-btn--ghost",
  default: "ex2e-btn",
};

/** Kit class string for a button variant. Unknown variants fall back to the plain button. */
export function buttonClass(variant) {
  return VARIANT_CLASS[variant] ?? VARIANT_CLASS.default;
}

/** Turn strings or {id,label,icon,variant} into one shape. The first choice is primary unless it sets a variant. */
export function normalizeChoices(choices) {
  if (!Array.isArray(choices)) return [];
  return choices.map((c, i) => {
    const o = typeof c === "string" ? { id: c, label: c } : (c ?? {});
    return {
      id: String(o.id),
      label: o.label ?? String(o.id),
      icon: o.icon ?? null,
      variant: o.variant ?? (i === 0 ? "primary" : "default"),
    };
  });
}

/** True when an Enter keydown should confirm the dialog. */
export function shouldConfirmOnEnter(event) {
  if (event?.key !== "Enter") return false;
  if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return false;
  return !["TEXTAREA", "BUTTON", "SELECT", "A"].includes(event.target?.tagName);
}

const BASE_CLASSES = ["exalted2e", "roll-dialog"];

function mergeClasses(extra) {
  return [...new Set([...BASE_CLASSES, ...(Array.isArray(extra) ? extra : [])])];
}

/** Kit options for a DialogV2.prompt config: base classes, kit OK button, rejectClose false unless set. */
export function decoratePromptConfig(config = {}) {
  const ok = config.ok ?? {};
  return {
    ...config,
    classes: mergeClasses(config.classes),
    rejectClose: config.rejectClose ?? false,
    ok: { ...ok, class: ok.class ?? buttonClass("primary") },
  };
}

/** Kit options for a DialogV2.wait config. The default (or first) button is primary, the rest plain. */
export function decorateWaitConfig(config = {}) {
  const buttons = Array.isArray(config.buttons) ? config.buttons : [];
  const defIdx = Math.max(0, buttons.findIndex(b => b?.default));
  return {
    ...config,
    classes: mergeClasses(config.classes),
    rejectClose: config.rejectClose ?? false,
    buttons: buttons.map((b, i) => ({ ...b, class: b?.class ?? buttonClass(i === defIdx ? "primary" : "default") })),
  };
}
