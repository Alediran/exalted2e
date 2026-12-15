import { EX2E } from "../config.mjs";
import { CASTE_ICON_DEFAULTS, casteIconAlpha, casteIconLayout, casteIconPath, supportsCasteIcon } from "../helpers/caste-icon.mjs";

const FLAG = "showCasteIcon";
const SCALE_FLAG = "casteIconScale";
const X_FLAG = "casteIconOffsetX";
const Y_FLAG = "casteIconOffsetY";
const SPRITE_KEY = "_ex2eCasteIcon";
const CACHE_KEY  = "_ex2eCasteIconKey";

/** Draws, updates or removes the caste icon at the top center of a token. */
export function refreshTokenCasteIcon(token) {
  const actor = token.actor;
  const show  = !!token.document?.getFlag("exalted2e", FLAG);
  const path  = show && actor?.type === "character" ? casteIconPath(actor.system.exaltType, actor.system.caste) : null;
  const alpha = path ? casteIconAlpha(actor.system.scenePeripheral, EX2E.ANIMA_THRESHOLDS) : 0;

  let sprite = token[SPRITE_KEY];
  if (sprite && (sprite.destroyed || sprite.parent !== token)) sprite = token[SPRITE_KEY] = null;

  if (!path || alpha <= 0) {
    if (sprite) { sprite.destroy(); token[SPRITE_KEY] = null; }
    token[CACHE_KEY] = null;
    return;
  }

  const doc    = token.document;
  const layout = casteIconLayout(token.w, token.h, {
    scale:   doc.getFlag("exalted2e", SCALE_FLAG),
    offsetX: doc.getFlag("exalted2e", X_FLAG),
    offsetY: doc.getFlag("exalted2e", Y_FLAG)
  });
  const key  = `${path}|${alpha}|${layout.size}|${layout.x}|${layout.y}`;
  if (sprite && token[CACHE_KEY] === key) return;
  token[CACHE_KEY] = key;

  foundry.canvas.loadTexture(path).then(texture => {
    if (token[CACHE_KEY] !== key || token.destroyed || !texture) return;
    let s = token[SPRITE_KEY];
    if (!s || s.destroyed || s.parent !== token) {
      s = new PIXI.Sprite();
      s.eventMode = "none";
      token.addChild(s);
      token[SPRITE_KEY] = s;
    }
    s.texture = texture;
    s.anchor.set(0.5, 0.5);
    s.width = s.height = layout.size;
    s.position.set(layout.x, layout.y);
    s.alpha = alpha;
  }).catch(err => console.error("exalted2e | caste icon load failed:", err));
}

/** Adds the "Show Caste Icon" checkbox to the Identity tab of the token and prototype token configs, right after Display Name. */
export function injectCasteIconField(app, html) {
  const root = html instanceof HTMLElement ? html : html?.[0];
  const actor = app.actor;
  if (!root || actor?.type !== "character" || !supportsCasteIcon(actor.system.exaltType)) return;
  if (root.querySelector(`[name="flags.exalted2e.${FLAG}"]`)) return;
  const anchor = root.querySelector('[name="displayName"]')?.closest(".form-group");
  if (!anchor) return;

  const doc = app.token ?? app.document;
  const flag = k => doc?.flags?.exalted2e?.[k] ?? doc?.getFlag?.("exalted2e", k);
  const checked = !!flag(FLAG);
  const L = k => game.i18n.localize(k);
  const num = (name, key, def, min, max, step, labelKey, hintKey) => `
    <div class="form-group">
      <label>${L(labelKey)} <span class="units">(${L("EX2E.TokenCasteIconDefault")}: ${def})</span></label>
      <div class="form-fields">
        <input type="number" name="flags.exalted2e.${name}" value="${flag(name) ?? def}" min="${min}" max="${max}" step="${step}">
      </div>
      <p class="hint">${L(hintKey)}</p>
    </div>`;
  const wrap = document.createElement("fieldset");
  wrap.className = "ex2e-caste-icon-fields";
  wrap.innerHTML = `
    <legend>${L("EX2E.TokenCasteIconGroup")}</legend>
    <div class="form-group">
      <label>${L("EX2E.TokenShowCasteIcon")}</label>
      <div class="form-fields">
        <input type="checkbox" name="flags.exalted2e.${FLAG}" ${checked ? "checked" : ""}>
      </div>
      <p class="hint">${L("EX2E.TokenShowCasteIconHint")}</p>
    </div>` +
    num(SCALE_FLAG, 0, CASTE_ICON_DEFAULTS.scale, 25, 300, 5, "EX2E.TokenCasteIconScale", "EX2E.TokenCasteIconScaleHint") +
    num(X_FLAG, 0, CASTE_ICON_DEFAULTS.offsetX, -100, 100, 5, "EX2E.TokenCasteIconOffsetX", "EX2E.TokenCasteIconOffsetXHint") +
    num(Y_FLAG, 0, CASTE_ICON_DEFAULTS.offsetY, -100, 100, 5, "EX2E.TokenCasteIconOffsetY", "EX2E.TokenCasteIconOffsetYHint");
  // The size and position fields only matter while the icon is on.
  const toggle = wrap.querySelector(`[name="flags.exalted2e.${FLAG}"]`);
  const dependents = [...wrap.querySelectorAll("input[type=number]")];
  const sync = () => dependents.forEach(i => { i.disabled = !toggle.checked; i.closest(".form-group").classList.toggle("disabled", !toggle.checked); });
  toggle.addEventListener("change", sync);
  sync();
  anchor.after(wrap);
}
