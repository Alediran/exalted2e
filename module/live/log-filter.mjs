// Pure helpers for the session log family filter. No Foundry imports (Vitest loads this).

const FAMILY_ICONS = {
  attack:  "fa-solid fa-burst",
  roll:    "fa-solid fa-dice-d10",
  charm:   "fa-solid fa-wand-magic-sparkles",
  combat:  "fa-solid fa-shield-halved",
  gm:      "fa-solid fa-crown",
  notice:  "fa-solid fa-circle-info",
  status:  "fa-solid fa-heart-pulse",
  system:  "fa-solid fa-gear",
  anima:   "fa-solid fa-fire",
  sorcery: "fa-solid fa-hat-wizard",
  undo:    "fa-solid fa-rotate-left",
};

/** Unique families, in first-seen order. Entries without a family are skipped. */
export function familiesOf(entries) {
  const seen = new Set();
  for (const e of entries ?? []) if (e?.family) seen.add(e.family);
  return [...seen];
}

/** All entries when family is "all" or falsy, else only that family. */
export function filterEntries(entries, family) {
  const list = entries ?? [];
  if (!family || family === "all") return list;
  return list.filter(e => e.family === family);
}

/** The family when it is present in the entries, else "all". */
export function resolveFilter(entries, family) {
  if (!family || family === "all") return "all";
  return familiesOf(entries).includes(family) ? family : "all";
}

/** FontAwesome classes for an entry: its own icon, else the family default. */
export function entryIcon(entry) {
  return entry?.icon || FAMILY_ICONS[entry?.family] || "fa-solid fa-circle";
}
