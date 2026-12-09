// module/combat/post-soak-math.mjs
// Pure helpers for the defender's per-mote post-soak damage reduction.

/**
 * What the defender may spend, or null when there is nothing to offer.
 * @param {{ rate?: number, scaledPostSoakPool?: number, peripheral?: number, personal?: number }} p
 */
export function postSoakMoteOffer({ rate = 0, scaledPostSoakPool = 0, peripheral = 0, personal = 0 } = {}) {
  if (!(rate > 0) || !(scaledPostSoakPool > 0)) return null;
  const periAvail = peripheral || 0;
  const persAvail = personal || 0;
  const available = periAvail + persAvail;
  if (!(available > 0)) return null;
  return { rate, damage: scaledPostSoakPool, periAvail, persAvail, available, maxSpend: Math.min(available, scaledPostSoakPool) };
}

/** Peripheral motes are spent first, the rest comes from the personal pool. */
export function splitMoteSpend(spent, periAvail) {
  const peripheral = Math.min(spent, periAvail);
  return { peripheral, personal: spent - peripheral };
}
