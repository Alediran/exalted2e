/**
 * New value for a clicked dot-rating pip. The first pip toggles to `min` only
 * when the track is already at 1; any other click sets that pip's value
 * (floored at min).
 */
export function resolveNewDotValue(clicked, current, min) {
  return (clicked === 1 && current === 1) ? min : Math.max(min, clicked);
}

const escAttr = s => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/**
 * HTML for a square-box track (the `boxRating` Handlebars helper).
 *
 * - `total` boxes are drawn (defaults to `max`).
 * - `floor` leading boxes are always filled and locked: no `data-value`, so
 *   clicks ignore them (e.g. Alchemical permanent Clarity under the temporary
 *   Clarity track). Box `i` after the floor carries `data-value = i - floor`,
 *   so the bound field stores only the part above the floor.
 * - Boxes whose value would exceed `max` render disabled.
 */
export function buildBoxRatingHtml({ name, value, max = 5, total, min = 0, floor = 0, floorTitle = "" } = {}) {
  const display = total ?? max;
  const lock    = Math.max(0, Math.min(display, Number(floor) || 0));
  const safeVal = Math.max(min, Math.min(max, value ?? 0));
  let html = `<div class="box-rating${lock ? " has-floor" : ""}" data-name="${escAttr(name)}" data-max="${max}" data-min="${min}" data-current="${safeVal}">`;
  for (let i = 1; i <= display; i++) {
    if (i <= lock) {
      html += `<span class="box filled locked" title="${escAttr(floorTitle || "—")}"></span>`;
      continue;
    }
    const v = i - lock;
    if (v > max) {
      html += `<span class="box disabled" title="—"></span>`;
    } else {
      const filled = v <= safeVal ? "filled" : "";
      html += `<span class="box ${filled}" data-value="${v}" title="${i}"></span>`;
    }
  }
  return html + "</div>";
}
