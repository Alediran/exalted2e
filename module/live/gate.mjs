// module/live/gate.mjs
// Call-site helper. Reads game.exalted2e.live at call time so callers never import live.mjs
// (that module pulls in UI classes and breaks Vitest).

export const liveFacade = () => globalThis.game?.exalted2e?.live ?? null;

/** Audience for a result: owners of `actors`, all GMs, and the current user. */
export function liveAudience(actors) {
  const ids = liveFacade()?.audienceForActors?.(actors) ?? [];
  const me = globalThis.game?.user?.id;
  return [...new Set(me ? [...ids, me] : ids)];
}

/** Every connected user, plus the current user. */
export function liveAudienceAll() {
  const ids = liveFacade()?.audienceAll?.() ?? [];
  const me = globalThis.game?.user?.id;
  return [...new Set(me ? [...ids, me] : ids)];
}

/** Connected GMs, plus any extra user ids. The current user is NOT added unless listed. */
export function liveAudienceGMs(extraIds = []) {
  const ids = liveFacade()?.audienceGMs?.() ?? [];
  return [...new Set([...ids, ...extraIds])];
}

/**
 * Play the 3D dice with Dice So Nice, if it is installed. Needs no ChatMessage.
 * Resolves when the animation ends. Never throws: a failed animation must not block the result.
 * @param {Roll} roll       an evaluated Foundry Roll
 * @param {string[]} users  user ids that see the dice
 */
export async function showDice(roll, users) {
  const dice3d = globalThis.game?.dice3d;
  if (!roll || typeof dice3d?.showForRoll !== "function") return;
  try {
    await dice3d.showForRoll(roll, globalThis.game.user, true, users?.length ? users : null, false);
  } catch (err) {
    console.warn("exalted2e | Dice So Nice animation failed", err);
  }
}

/** Localizer for builders. */
export const liveFormat = (key, data) =>
  data ? game.i18n.format(key, data) : game.i18n.localize(key);

/**
 * Setting off (or no facade): run `legacy` and return its value (a ChatMessage for chat cards).
 * Setting on: build the event fields and emit them. Returns null. If emit fails, run `legacy` so
 * the result is never lost.
 * @param {() => object} buildFields  lazy, so nothing is built when the setting is off
 * @param {() => Promise<any>} legacy  the old chat-card code
 * @param {{ beforeEmit?: () => Promise<any> }} [opts]  runs only on the ephemeral path, before the
 *   event goes out (used to wait for the 3D dice so the toast does not give the result away)
 */
export async function presentOrLegacy(buildFields, legacy, { beforeEmit } = {}) {
  const live = liveFacade();
  if (!live?.isEnabled?.()) return legacy();
  try {
    const fields = buildFields();
    if (beforeEmit) await beforeEmit(fields);
    await live.emit(fields);
    return null;
  } catch (err) {
    console.error("exalted2e | ephemeral emit failed, falling back to chat card", err);
    return legacy();
  }
}
