// Pure helper for splat switches (no Foundry imports; Vitest loads this file).

/**
 * Caste to use after the exalt type changes. Keeps the current caste when the
 * new type has it, otherwise the first caste of the new type, otherwise "".
 * @param {string} newType        new exaltType key
 * @param {string} currentCaste   caste before the switch
 * @param {Record<string, Record<string, string>>} castesTable  EX2E.castes
 */
export function casteAfterSplatSwitch(newType, currentCaste, castesTable) {
  const keys = Object.keys(castesTable?.[newType] ?? {});
  if (currentCaste && keys.includes(currentCaste)) return currentCaste;
  return keys[0] ?? "";
}
