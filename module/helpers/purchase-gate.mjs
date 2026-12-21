/** Item types that cost XP to add while Purchase Mode is on. */
export const PURCHASE_ITEM_TYPES = ["charm", "spell", "knack", "background"];

/**
 * True when adding this item to the actor needs an XP purchase confirmation.
 * Works on raw item data and on item documents.
 * @param {Actor} actor
 * @param {object} item  item data or document
 * @param {object} [operation]  create operation or hook options
 */
export function itemNeedsPurchaseConfirm(actor, item, operation = {}) {
  if (actor?.type !== "character" || !actor.system?.purchaseLocked) return false;
  if (!PURCHASE_ITEM_TYPES.includes(item?.type)) return false;
  const ex = operation?.exalted2e ?? {};
  if (ex.mergedGrant || ex.echoGrant) return false;
  if (item?.system?.mergedIds?.length) return false;
  if (item?.flags?.exalted2e?.purchaseConfirmed) return false;
  return true;
}
