/**
 * Pure rule for the Anima Flux region of a deleted token. No Foundry globals,
 * so Vitest can load it directly.
 *
 * The flux region is created attached to its token
 * (`attachment: { token: tokenId }`). Foundry itself deletes the regions
 * attached to a token when the token is deleted, so a second delete from our
 * deleteToken hook is rejected by the server ("Region ... does not exist!").
 * Only a region that is NOT attached to the deleted token (made by an older
 * version of the system) still needs our delete.
 *
 * Foundry resolves `region.attachment.token` into the TokenDocument (client/documents/region.mjs:
 * `this.attachment.token = this.parent?.tokens.get(this._source.attachment.token)`), while the
 * source data holds the id string. Accept both: comparing the document with an id string said
 * "not attached" every time, so the hook deleted a region Foundry was deleting too.
 *
 * @param {{ attachment?: { token?: string|{id?: string}|null }, _source?: { attachment?: { token?: string|null } } }|null} region
 * @param {string} tokenId  id of the deleted token
 */
export function fluxRegionNeedsManualRemoval(region, tokenId) {
  if (!region) return false;
  const t = region.attachment?.token;
  const attachedId = typeof t === "string" ? t : (t?.id ?? region._source?.attachment?.token ?? null);
  return attachedId !== tokenId;
}
