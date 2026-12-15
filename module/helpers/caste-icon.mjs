// Pure helpers for the token caste icon. No Foundry imports (Vitest loads this file).

/** Exalt types whose tokens may show a caste icon. */
export const CASTE_ICON_TYPES = ["solar", "lunar", "abyssal", "sidereal", "infernal"];

/** Folder under assets/icons/caste for each exalt type. */
const FOLDER = { solar: "solar", lunar: "lunar", abyssal: "abyssal", sidereal: "sidereal", infernal: "infernal" };

/** Caste keys whose file name is not just the capitalized key. */
const FILE_NAMES = {
  lunar:   { full: "FullMoon", changing: "ChangingMoon", no: "NoMoon", casteless: "Casteless" },
  // Abyssal keeps the Solar caste keys; the files use the Deathknight caste names.
  abyssal: { dawn: "Dusk", zenith: "Midnight", twilight: "Daybreak", night: "Day", eclipse: "Moonshadow" }
};

const BASE = "systems/exalted2e/assets/icons/caste";

/** True when this exalt type can show a caste icon on its token. */
export function supportsCasteIcon(exaltType) {
  return CASTE_ICON_TYPES.includes(exaltType);
}

/** Path of the caste icon, or null when the type or caste has no icon. */
export function casteIconPath(exaltType, caste) {
  if (!supportsCasteIcon(exaltType) || !caste) return null;
  const key  = String(caste).toLowerCase();
  const file = FILE_NAMES[exaltType]?.[key] ?? key.charAt(0).toUpperCase() + key.slice(1);
  return `${BASE}/${FOLDER[exaltType]}/${file}.webp`;
}

/**
 * Icon opacity for the peripheral motes spent this scene.
 * 0 = hidden, 1-3 motes = 0.5, 4 or more = 1.
 */
export function casteIconAlpha(scenePeripheral, thresholds = { dim: 1, glowing: 4 }) {
  const spent = Number(scenePeripheral) || 0;
  if (spent >= thresholds.glowing) return 1;
  if (spent >= thresholds.dim) return 0.5;
  return 0;
}

/** Default layout values: scale 100 (percent of the base size), no offset. */
export const CASTE_ICON_DEFAULTS = { scale: 100, offsetX: 0, offsetY: 0 };

const clampNum = (v, min, max, fallback) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

/**
 * Icon size and position in token pixels.
 * Base size is 31.5% of the token width (22 to 58 px); scale is a percent of that.
 * offsetX and offsetY are percents of the token width and height. The default
 * (0, 0) centers the icon on the top edge; negative Y moves it up, positive Y down.
 * @returns {{size:number, x:number, y:number}}
 */
export function casteIconLayout(tokenW, tokenH, opts = {}) {
  const scale   = clampNum(opts.scale,   25, 300, CASTE_ICON_DEFAULTS.scale);
  const offsetX = clampNum(opts.offsetX, -100, 100, CASTE_ICON_DEFAULTS.offsetX);
  const offsetY = clampNum(opts.offsetY, -100, 100, CASTE_ICON_DEFAULTS.offsetY);
  const base = Math.min(58, Math.max(22, tokenW * 0.315));
  return {
    size: Math.round(base * scale / 100),
    x: tokenW / 2 + tokenW * offsetX / 100,
    y: tokenH * offsetY / 100
  };
}
