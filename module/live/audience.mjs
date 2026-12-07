// module/live/audience.mjs
// Pure audience helpers. The caller passes plain user objects and an owner predicate.

/**
 * @param {Array<{id:string,isGM:boolean,active:boolean}>} users
 * @param {(user:object) => boolean} isOwner  true when the user owns an involved actor
 * @param {{ includeGMs?: boolean, activeOnly?: boolean }} [opts]
 * @returns {string[]} unique user ids
 */
export function resolveAudience(users, isOwner, { includeGMs = true, activeOnly = true } = {}) {
  const ids = new Set();
  for (const u of users ?? []) {
    if (activeOnly && !u.active) continue;
    if ((includeGMs && u.isGM) || isOwner(u)) ids.add(u.id);
  }
  return [...ids];
}

export const isInAudience = (event, userId) => Array.isArray(event?.audience) && event.audience.includes(userId);
