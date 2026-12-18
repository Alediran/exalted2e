// Pure helper: token size for a Mass Combat unit from its Magnitude (no Foundry imports).

/** Magnitude per grid step: 1-3 fill one square, 4-6 two squares, and so on. */
export const MAGNITUDE_PER_STEP = 3;
/** Largest token, in grid squares. */
export const MAX_UNIT_GRID_SIZE = 4;
/** Image scale of a routed unit (Magnitude 0) and of the smallest unit in a step. */
export const ROUTED_SCALE = 0.5;
export const MIN_STEP_SCALE = 0.7;

/**
 * Grid size steps up every {@link MAGNITUDE_PER_STEP} Magnitude. Inside a step the
 * image grows from {@link MIN_STEP_SCALE} to 1 as Magnitude fills the step.
 * @param {number} magnitude
 * @returns {{ size: number, scale: number }}
 */
export function unitTokenSize(magnitude) {
  const m = Math.max(0, Math.floor(Number(magnitude) || 0));
  if (m === 0) return { size: 1, scale: ROUTED_SCALE };
  const step = Math.floor((m - 1) / MAGNITUDE_PER_STEP);
  const size = Math.min(MAX_UNIT_GRID_SIZE, 1 + step);
  // Beyond the largest step the image stays full size.
  const within = step + 1 > MAX_UNIT_GRID_SIZE ? MAGNITUDE_PER_STEP : ((m - 1) % MAGNITUDE_PER_STEP) + 1;
  const scale = MIN_STEP_SCALE + (1 - MIN_STEP_SCALE) * ((within - 1) / (MAGNITUDE_PER_STEP - 1));
  return { size, scale: Math.round(scale * 100) / 100 };
}

/** Token document update data for a unit with this Magnitude. */
export function unitTokenUpdate(magnitude) {
  const { size, scale } = unitTokenSize(magnitude);
  return { width: size, height: size, "texture.scaleX": scale, "texture.scaleY": scale };
}
