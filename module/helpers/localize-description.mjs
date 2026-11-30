/** Pick the override for `lang` if non-empty, else the default. Foundry-free. */
export function localizedDescription(descDefault, descMap, lang) {
  const override = descMap?.[lang];
  return (override && override.trim()) ? override : (descDefault ?? "");
}

/** Foundry wrapper: resolve an item's description for the current UI language. */
export function itemDescription(item) {
  return localizedDescription(item?.system?.description, item?.system?.descriptions, game.i18n.lang);
}

/**
 * Foundry wrapper: the item's description for the current UI language, run
 * through enrichHTML (links, inline rolls) relative to the item. "" when there
 * is no text. The result is trusted HTML: print it only in a template block
 * body with {{{ }}}, never through a hash arg of the ex2eCard helpers.
 */
export async function enrichedItemDescription(item) {
  const html = itemDescription(item);
  if (!html) return "";
  return foundry.applications.ux.TextEditor.implementation.enrichHTML(html, { relativeTo: item });
}
