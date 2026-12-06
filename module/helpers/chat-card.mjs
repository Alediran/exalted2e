/**
 * Chat card design system — pure HTML builders.
 * Spec: docs/superpowers/specs/2026-11-27-chat-card-design-system-design.md
 *
 * Both paths use these builders: the Handlebars helpers (ex2eCard,
 * ex2eCardSection, ex2eCardBanner in helpers/handlebars.mjs) and JS code
 * that builds a card's content directly. Text fields are escaped here;
 * `html` / `body` arguments are TRUSTED HTML built by our own code — a
 * caller that puts a user-supplied name into them must escape it first.
 */
import { EX2E } from "../config.mjs";

const FALLBACK_FAMILY = "roll";
const BANNER_STATES   = new Set(["success", "failure", "botch", "warning", "info"]);
const BUTTON_VARIANTS = new Set(["primary", "danger", "done"]);
const _warnedFamilies = new Set();

/** Escape text for HTML element content and double-quoted attributes. */
export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Test hook: forget which unknown family keys were already warned about. */
export function _resetFamilyWarnings() { _warnedFamilies.clear(); }

/**
 * Registry entry for a family key, plus `key`. Missing key → "roll" silently;
 * unknown key → "roll" and one console.warn per key.
 */
export function resolveCardFamily(key) {
  const families = EX2E.chatCardFamilies;
  if (key && Object.hasOwn(families, key)) return { key, ...families[key] };
  if (key && !_warnedFamilies.has(key)) {
    _warnedFamilies.add(key);
    console.warn(`exalted2e | unknown chat card family "${key}", using "${FALLBACK_FAMILY}"`);
  }
  return { key: FALLBACK_FAMILY, ...families[FALLBACK_FAMILY] };
}

/** Card family for an item posted to chat. */
export function itemCardFamily(itemType) {
  if (itemType === "charm") return "charm";
  if (itemType === "spell") return "sorcery";
  return FALLBACK_FAMILY;
}

/** camelCase data key → data-kebab-case attribute name. */
function dataAttrName(key) {
  const name = String(key).replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase().replace(/[^a-z0-9-]/g, "");
  return name ? "data-" + name : "";
}

/** `.ex2e-card__section`; `html` is trusted. Empty → "". */
export function buildSectionHtml({ label, html } = {}) {
  const body = String(html ?? "");
  if (!label && !body.trim()) return "";
  const labelHtml = label ? `<div class="ex2e-card__label">${escapeHtml(label)}</div>` : "";
  return `<div class="ex2e-card__section">${labelHtml}${body}</div>`;
}

/** Result banner. Unknown state → info. No text → "". */
export function buildBannerHtml({ state, text, detail } = {}) {
  if (!text && text !== 0) return "";
  const s = BANNER_STATES.has(state) ? state : "info";
  const detailHtml = (detail || detail === 0)
    ? `<span class="ex2e-card__banner-detail">${escapeHtml(detail)}</span>` : "";
  return `<div class="ex2e-card__banner ex2e-card__banner--${s}">`
    + `<span class="ex2e-card__banner-text">${escapeHtml(text)}</span>${detailHtml}</div>`;
}

/** Button row. `actions`: [{ label, icon?, variant?, className?, data?, disabled? }]. */
export function buildActionsHtml(actions) {
  if (!Array.isArray(actions)) return "";
  const list = actions.filter(Boolean);
  if (list.length === 0) return "";
  const buttons = list.map(a => {
    const classes = ["ex2e-btn"];
    if (BUTTON_VARIANTS.has(a.variant)) classes.push(`ex2e-btn--${a.variant}`);
    if (a.className) classes.push(String(a.className));
    const tooltip = a.tooltip ? ` data-tooltip="${escapeHtml(a.tooltip)}"` : "";
    const data = Object.entries(a.data ?? {})
      .filter(([, v]) => v !== null && v !== undefined)
      .map(([k, v]) => [dataAttrName(k), v])
      .filter(([name]) => name)
      .map(([name, v]) => ` ${name}="${escapeHtml(String(v))}"`).join("");
    const disabled = a.disabled ? " disabled" : "";
    const icon = a.icon ? `<i class="${escapeHtml(a.icon)}"></i> ` : "";
    return `<button type="button" class="${escapeHtml(classes.join(" "))}"${tooltip}${data}${disabled}>${icon}${escapeHtml(a.label)}</button>`;
  }).join("");
  return `<div class="ex2e-card__actions">${buttons}</div>`;
}

/** Header: icon (or image), title, subtitle, optional GM badge. */
function buildHeaderHtml({ family, icon, img, title, subtitle, gm, gmLabel }) {
  const iconInner = img
    ? `<img src="${escapeHtml(img)}" alt="">`
    : `<i class="${escapeHtml(icon || family.defaultIcon)}"></i>`;
  const titleHtml    = (title || title === 0) ? `<div class="ex2e-card__title">${escapeHtml(title)}</div>` : "";
  const subtitleHtml = (subtitle || subtitle === 0) ? `<div class="ex2e-card__subtitle">${escapeHtml(subtitle)}</div>` : "";
  const gmHtml       = gm ? `<span class="ex2e-card__gm">${escapeHtml(gmLabel || "GM")}</span>` : "";
  return `<div class="ex2e-card__header">`
    + `<span class="ex2e-card__icon">${iconInner}</span>`
    + `<div class="ex2e-card__heading">${titleHtml}${subtitleHtml}</div>`
    + gmHtml + `</div>`;
}

/**
 * A whole card. Order: header, sections, banner, body, actions.
 * `sections[].html` and `body` are trusted HTML.
 */
export function buildCardHtml({
  family, icon, img, title, subtitle, gm = false, gmLabel, cardClass,
  sections = [], banner = null, body = "", actions = [],
} = {}) {
  const fam = resolveCardFamily(family);
  const classes = ["ex2e-card", fam.cssClass];
  if (cardClass) classes.push(String(cardClass));
  return `<div class="${escapeHtml(classes.join(" "))}">`
    + buildHeaderHtml({ family: fam, icon, img, title, subtitle, gm, gmLabel })
    + (sections ?? []).filter(Boolean).map(buildSectionHtml).join("")
    + (banner ? buildBannerHtml(banner) : "")
    + String(body ?? "")
    + buildActionsHtml(actions)
    + `</div>`;
}

/** Header-only notice card (e.g. "Shaping interrupted"). */
export function buildNoticeHtml({ icon, title, subtitle, family = "notice" } = {}) {
  return buildCardHtml({ family, icon, title, subtitle });
}
