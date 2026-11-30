/**
 * Pure outcome math for the demon-summoning flow (ui/demon-summon-flow.mjs).
 * No Foundry globals, so Vitest can load it directly.
 */

/**
 * Outcome of a demon-binding roll.
 * - "botched": the roll botched. The demon arrives unbound and may be hostile.
 * - "failed":  fewer successes than the difficulty. The demon resists binding.
 * - "bound":   bound; `unit` is "week" (net 0), "month" (net 1) or "year" (net 2+).
 * @param {object} p
 * @param {number}  [p.successes=0]
 * @param {number}  [p.difficulty=0]
 * @param {boolean} [p.isBotch=false]
 * @returns {{ state: "bound"|"failed"|"botched", net: number|null, unit: string|null }}
 */
export function demonSummonOutcome({ successes = 0, difficulty = 0, isBotch = false } = {}) {
  if (isBotch) return { state: "botched", net: null, unit: null };
  const net = (Number(successes) || 0) - (Number(difficulty) || 0);
  if (net < 0) return { state: "failed", net, unit: null };
  const unit = net === 0 ? "week" : net === 1 ? "month" : "year";
  return { state: "bound", net, unit };
}
