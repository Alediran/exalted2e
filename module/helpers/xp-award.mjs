/**
 * Pure helpers for the end-of-session Award XP dialog (Exalted 2e core rules).
 *
 * Basic award: 4 points (2 for short sessions, 6 for long planned ones).
 * Bonus award: 1 point, per player. Stunt award: 1 point, per player.
 * Story award: 5 points for the whole group. Long-term award: variable.
 */

export const XP_AWARD = Object.freeze({
  basicChoices: [0, 2, 4, 6],
  basicDefault: 4,
  story:        5,
  bonus:        1,
  stunt:        1,
  maxExtra:     99,
});

const toInt = (v, fallback = 0) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : fallback;
};

/**
 * XP for one player. A player who is not present gets nothing.
 * @param {{present?:boolean, bonus?:boolean, stunt?:boolean}} row
 * @param {{basic?:number, story?:boolean, extra?:number}} group
 */
export function playerAward(row, group = {}) {
  if (!row?.present) return 0;
  const basic = XP_AWARD.basicChoices.includes(toInt(group.basic, XP_AWARD.basicDefault))
    ? toInt(group.basic, XP_AWARD.basicDefault) : XP_AWARD.basicDefault;
  const extra = Math.min(XP_AWARD.maxExtra, Math.max(0, toInt(group.extra)));
  return basic
    + (group.story ? XP_AWARD.story : 0)
    + extra
    + (row.bonus ? XP_AWARD.bonus : 0)
    + (row.stunt ? XP_AWARD.stunt : 0);
}

/** Awards for every present player with more than 0 XP: [{ id, xp }]. */
export function computeAwards(rows, group) {
  return (rows ?? [])
    .map(r => ({ id: r.id, xp: playerAward(r, group) }))
    .filter(a => a.xp > 0);
}

/** Read the dialog form into { group, rows, note }. */
export function readAwardForm(root) {
  const q = sel => root.querySelector(sel);
  const group = {
    basic: toInt(q('[name="basic"]')?.value, XP_AWARD.basicDefault),
    story: !!q('[name="story"]')?.checked,
    extra: toInt(q('[name="extra"]')?.value),
  };
  const rows = [...root.querySelectorAll("[data-award-row]")].map(el => ({
    id:      el.dataset.awardRow,
    present: !!el.querySelector('[name="present"]')?.checked,
    bonus:   !!el.querySelector('[name="bonus"]')?.checked,
    stunt:   !!el.querySelector('[name="stunt"]')?.checked,
  }));
  return { group, rows, note: (q('[name="note"]')?.value ?? "").trim() };
}

/** Text for the chat notice: "A +6, B +5". */
export function describeAwards(awards, nameFor) {
  return awards.map(a => `${nameFor(a.id)} +${a.xp}`).join(", ");
}
