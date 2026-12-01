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
 * @param {{ attachment?: { token?: string|null } }|null} region
 * @param {string} tokenId  id of the deleted token
 */
export function fluxRegionNeedsManualRemoval(region, tokenId) {
  if (!region) return false;
  return (region.attachment?.token ?? null) !== tokenId;
}
