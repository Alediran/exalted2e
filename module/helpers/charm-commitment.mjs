// module/helpers/charm-commitment.mjs
// Charms with a long duration commit the motes they cost while active. Pure: no Foundry globals.

const COMMITTING_DURATIONS = new Set([
  "oneScene", "oneDay", "oneWeek", "oneMonth", "oneSeason",
  "indefinite", "untilReleased", "untilCalibration"
]);

const POOLS = ["personal", "peripheral"];

/**
 * True when a charm keeps its motes committed while active.
 * @param {string} duration  system.duration of the charm
 * @param {{marker?: boolean}} [opts]  marker: the cost formula has [committed]
 */
export function commitsMotes(duration, { marker = false } = {}) {
  return !!marker || COMMITTING_DURATIONS.has(duration);
}

/** Per-pool amounts from an ExaltedActor.spendMotes breakdown. NPC ("motes") breakdowns give zero. */
export function commitmentFromBreakdown(breakdown) {
  const out = { personal: 0, peripheral: 0 };
  if (!breakdown) return out;
  if (POOLS.includes(breakdown.primaryPool))   out[breakdown.primaryPool]   += Number(breakdown.fromPrimary)   || 0;
  if (POOLS.includes(breakdown.secondaryPool)) out[breakdown.secondaryPool] += Number(breakdown.fromSecondary) || 0;
  return out;
}

export function addCommitment(a, b) {
  return {
    personal:   (Number(a?.personal)   || 0) + (Number(b?.personal)   || 0),
    peripheral: (Number(a?.peripheral) || 0) + (Number(b?.peripheral) || 0)
  };
}

export function subtractCommitment(a, b) {
  return {
    personal:   Math.max(0, (Number(a?.personal)   || 0) - (Number(b?.personal)   || 0)),
    peripheral: Math.max(0, (Number(a?.peripheral) || 0) - (Number(b?.peripheral) || 0))
  };
}

/**
 * Add an Infinite Mastery commitment (motes held by the mastery effect, in the chosen pool) to a charm's
 * committedMotes flag, for display. Returns the flag value unchanged when there is no commitment.
 */
export function withMasteryCommitment(committed, mastery, pool = "peripheral") {
  const m = Number(mastery) || 0;
  if (m <= 0) return committed ?? null;
  return addCommitment(committed, pool === "personal" ? { personal: m, peripheral: 0 } : { personal: 0, peripheral: m });
}

/** Sum the committedMotes flag of every active charm in `items`. */
export function sumCharmCommitments(items) {
  let total = { personal: 0, peripheral: 0 };
  for (const item of items ?? []) {
    if (item.type !== "charm" || !item.system?.active) continue;
    total = addCommitment(total, item.flags?.exalted2e?.committedMotes);
  }
  return total;
}

const isZero = (c) => !c || ((Number(c.personal) || 0) === 0 && (Number(c.peripheral) || 0) === 0);

/**
 * Decide what happens to the committedMotes flag when a charm is activated.
 * @returns {{op: "none"|"set"|"clear", value: object|null, committed: object|null, released: object|null}}
 *   value: new flag value; committed: this activation's amount (ledger); released: what a turn-off freed (ledger)
 */
export function planCommitmentOnActivate({
  duration, marker = false, breakdown = null, turningOff = false,
  stackable = false, wasActive = false, current = null
} = {}) {
  if (turningOff) {
    if (isZero(current)) return { op: "none", value: null, committed: null, released: null };
    return { op: "clear", value: null, committed: null, released: addCommitment(current, null) };
  }
  if (!commitsMotes(duration, { marker })) return { op: "none", value: null, committed: null, released: null };
  const committed = commitmentFromBreakdown(breakdown);
  if (isZero(committed)) return { op: "none", value: null, committed: null, released: null };
  const base  = (stackable && wasActive) ? current : null;
  return { op: "set", value: addCommitment(base, committed), committed, released: null };
}

/** Decide what happens to the flag when an activation is undone from its ledger. */
export function planCommitmentOnReverse({ ledger = {}, current = null, stacksLeft = 0 } = {}) {
  if (ledger.stackedOn) {
    if (!ledger.committed) return { op: "none" };
    const value = subtractCommitment(current, ledger.committed);
    return (stacksLeft <= 0 || isZero(value)) ? { op: "clear" } : { op: "set", value };
  }
  if (ledger.toggledOn) return { op: "clear" };
  if (ledger.toggledOff && ledger.releasedCommitted) return { op: "set", value: ledger.releasedCommitted };
  return { op: "none" };
}

/** Turn a plan into an Item#update payload. */
export function commitmentFlagUpdate(plan) {
  if (plan?.op === "set")   return { "flags.exalted2e.committedMotes": plan.value };
  if (plan?.op === "clear") return { "flags.exalted2e.-=committedMotes": null };
  return {};
}
