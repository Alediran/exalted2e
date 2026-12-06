import {
  EFFECT_CATEGORY_IDS, categoryOf, isEffectActive, summarizeEffect,
  matchesFilter, categoryCounts, effectKey, resolveActiveOnly, rowKind
} from "../../helpers/effects-filter.mjs";
import { CHARM_EFFECT_OFF_VALUES } from "../../helpers/effects-categories.mjs";

const NAME_SELECTOR   = ".effect-enable-row, .checkbox-label";
const HEADER_SELECTOR = ".effect-section-header-row, .effect-enable-row, .checkbox-label";
const CONTROL_SELECTOR = "input[name], select[name], textarea[name]";

const CAT_KEYS = {
  all: "EX2E.EffectCatAll", attack: "EX2E.EffectCatAttack", target: "EX2E.EffectCatTarget",
  defense: "EX2E.EffectCatDefense", damage: "EX2E.EffectCatDamage", health: "EX2E.EffectCatHealth",
  resources: "EX2E.EffectCatResources", social: "EX2E.EffectCatSocial", special: "EX2E.EffectCatSpecial"
};

/** UI state store: scope ("base", "tier-0", ...) -> { category, query, activeOnly, collapsed }. */
export function createEffectsUiState() {
  return new Map();
}

function scopeState(store, scope) {
  if (!store.has(scope)) {
    store.set(scope, { category: "all", query: "", activeOnly: null, collapsed: new Set() });
  }
  return store.get(scope);
}

/** Row title: the header text without option lists or our injected nodes. */
function readName(section, id) {
  const el = section.querySelector(NAME_SELECTOR) ?? section.querySelector("label");
  if (!el) return id;
  const clone = el.cloneNode(true);
  clone.querySelectorAll("select, .effect-summary, .effects-chevron, .effect-help").forEach(n => n.remove());
  let text = clone.textContent.replace(/\s+/g, " ").trim();
  if (!text) text = (section.querySelector("label")?.textContent ?? "").replace(/\s+/g, " ").trim();
  return text || id;
}

function readEntry(section, scope, categoryMap) {
  const id = section.dataset.effect;
  // Sections with no enable row or header cannot host a chevron.
  const header = section.querySelector(HEADER_SELECTOR);
  const controls = [...section.querySelectorAll(CONTROL_SELECTOR)]
    .filter(el => !el.name.endsWith(".modeExclusive"));
  const body = section.querySelector(".effect-body");
  const fields = body
    ? [...body.querySelectorAll(CONTROL_SELECTOR)].map(el => ({
        label: el.closest(".field-group")?.querySelector("label")?.textContent ?? "",
        type: el.type, checked: el.checked, value: el.value
      }))
    : [];
  return {
    section, id, header, body,
    kind: section.dataset.layout === "field" ? "field" : rowKind({ hasBody: !!body, hasAdd: !!section.querySelector('[data-action^="add"], [data-add]'),
      controls: controls.map(c => ({ type: c.type })) }),
    key: effectKey(scope, id),
    name: readName(section, id),
    category: categoryOf(categoryMap, id),
    active: isEffectActive(controls.map(c => ({ type: c.type, checked: c.checked, value: c.value })),
      CHARM_EFFECT_OFF_VALUES[id]),
    summary: summarizeEffect(fields)
  };
}

/**
 * Wire every `.effects-panel` under `root`. Call from `_onRender`.
 * Inputs keep their names, so Foundry's submitOnChange still saves everything.
 */
export function wireEffectsPanels(root, store, categoryMap) {
  const L = k => game.i18n.localize(k);

  for (const panel of root.querySelectorAll(".effects-panel")) {
    const scope = panel.dataset.scope;
    const state = scopeState(store, scope);
    const withPills = scope === "base";
    const entries = [...panel.querySelectorAll(".effect-section[data-effect]")]
      .map(section => readEntry(section, scope, categoryMap));

    // Toolbar (search, active-only, collapse-all) and pills.
    panel.querySelector(":scope > .effects-toolbar")?.remove();
    const bar = document.createElement("div");
    bar.className = "effects-toolbar";
    const pillHtml = withPills
      ? `<div class="effects-pills">${["all", ...EFFECT_CATEGORY_IDS].map(c =>
          `<button type="button" class="effects-pill" data-category="${c}">${L(CAT_KEYS[c])} <span class="effects-pill-count"></span></button>`).join("")}</div>`
      : "";
    bar.innerHTML = `
      <div class="effects-controls">
        <input type="search" class="effects-search" placeholder="${L("EX2E.EffectsSearch")}">
        <label class="effects-active-toggle"><input type="checkbox" class="effects-active-only"> ${L("EX2E.EffectsActiveOnly")}</label>
        <button type="button" class="effects-collapse-all"></button>
      </div>${pillHtml}`;
    panel.prepend(bar);
    // Unnamed controls must not trigger Foundry's form submit.
    bar.addEventListener("change", ev => ev.stopPropagation());
    bar.addEventListener("keydown", ev => { if (ev.key === "Enter") ev.preventDefault(); });

    const search = bar.querySelector(".effects-search");
    const activeToggle = bar.querySelector(".effects-active-only");
    const collapseAll = bar.querySelector(".effects-collapse-all");
    search.value = state.query;

    // Chevron and summary on every row that has fields.
    for (const e of entries) {
      e.section.querySelectorAll(".effects-chevron, .effect-summary").forEach(n => n.remove());
      // The help icons sit inside the enable label: a click must not toggle the checkbox.
      e.section.querySelectorAll(".effect-help").forEach(i =>
        i.addEventListener("click", ev => ev.preventDefault()));
      if (!e.body || !e.header) continue;
      const chevron = document.createElement("button");
      chevron.type = "button";
      chevron.className = "effects-chevron";
      chevron.title = L("EX2E.EffectsToggleRow");
      chevron.innerHTML = '<i class="fa-solid fa-chevron-down"></i>';
      chevron.addEventListener("click", ev => {
        ev.preventDefault(); ev.stopPropagation();
        if (state.collapsed.has(e.key)) state.collapsed.delete(e.key); else state.collapsed.add(e.key);
        apply();
      });
      const summary = document.createElement("span");
      summary.className = "effect-summary";
      summary.textContent = e.summary;
      // Clicking the summary inside the label toggles the row, not the checkbox.
      summary.addEventListener("click", ev => { ev.preventDefault(); chevron.click(); });
      e.header.append(summary, chevron);
      e.chevron = chevron;
    }

    const apply = () => {
      const anyActive = entries.some(e => e.active);
      const activeOnly = resolveActiveOnly(state.activeOnly, anyActive);
      const filter = { category: state.category, query: state.query, activeOnly };
      for (const e of entries) {
        e.section.hidden = !matchesFilter(e, filter);
        const collapsed = !!e.body && state.collapsed.has(e.key);
        e.section.classList.toggle("effect-collapsed", collapsed);
        e.section.classList.toggle("effect-active", e.active);
        for (const k of ["simple", "field", "list"]) e.section.classList.toggle(`effect-${k}`, e.kind === k);
        e.chevron?.setAttribute("aria-expanded", String(!collapsed));
      }
      activeToggle.checked = activeOnly;
      activeToggle.disabled = !anyActive;
      const openable = entries.filter(e => e.active && e.body);
      const allCollapsed = openable.length > 0 && openable.every(e => state.collapsed.has(e.key));
      collapseAll.textContent = L(allCollapsed ? "EX2E.EffectsExpandAll" : "EX2E.EffectsCollapseAll");
      collapseAll.disabled = openable.length === 0;
      const counts = categoryCounts(entries);
      for (const pill of bar.querySelectorAll(".effects-pill")) {
        const c = pill.dataset.category;
        pill.classList.toggle("active", state.category === c);
        const badge = pill.querySelector(".effects-pill-count");
        badge.textContent = counts[c] ? String(counts[c]) : "";
      }
    };

    search.addEventListener("input", () => { state.query = search.value; apply(); });
    activeToggle.addEventListener("change", () => { state.activeOnly = activeToggle.checked; apply(); });
    collapseAll.addEventListener("click", () => {
      const openable = entries.filter(e => e.active && e.body);
      const allCollapsed = openable.every(e => state.collapsed.has(e.key));
      for (const e of openable) { if (allCollapsed) state.collapsed.delete(e.key); else state.collapsed.add(e.key); }
      apply();
    });
    bar.querySelectorAll(".effects-pill").forEach(pill =>
      pill.addEventListener("click", () => { state.category = pill.dataset.category; apply(); }));

    apply();
  }
}
