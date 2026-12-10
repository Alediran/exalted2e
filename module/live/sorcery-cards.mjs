// module/live/sorcery-cards.mjs
// Phase 10, Batch D: spec composers for sorcery cards and the Greater Sign card, plus the pure undo helper.
// Specs go through presentCard (declarations.mjs). `t(key, data?)` is passed in. No Foundry imports.

const kv = (label, value) => `${label}: ${value}`;

/** The actor an undo writes to, or null. Used for the permission check and the audience. */
export function undoActorId(undo) {
  if (!undo) return null;
  if (undo.kind === "damage") return undo.targetId ?? null;
  return undo.record?.actorId ?? null;
}

/** Spell cast card. `record` is the same ledger the chat card keeps in flags.exalted2e.spellCast. */
export function spellCastSpec({ actorName, traditionLabel, circleLabel, motesSpent, motePoolLabel, wpSpent, record }, t) {
  return {
    type: "sorcery.spellCast", icon: "fa-solid fa-wand-sparkles",
    title: record.spellName,
    lines: [
      [actorName, traditionLabel, circleLabel].filter(Boolean).join(" · "),
      kv(t("EX2E.Motes"), `${motesSpent} ${motePoolLabel}`),
      wpSpent > 0 ? kv(t("EX2E.Willpower"), wpSpent) : "",
    ],
    payload: { spellId: record.spellId, undo: { kind: "spell", record: { ...record } } },
  };
}

/** One line per target of a spell attack. */
function targetLine(r, damageTypeLabel, t) {
  const verdict = `${r.hit ? t("EX2E.Hit") : t("EX2E.Miss")} (${t("EX2E.DV")} ${r.hitDV})`;
  if (!r.hit) return `${r.targetName}: ${verdict}`;
  if (r.hardnessStops) return `${r.targetName}: ${verdict} · ${t("EX2E.HardnessStopsAttack")}`;
  const min = r.minApplied ? ` · ${t("EX2E.SpellMinimumDamage")}` : "";
  return `${r.targetName}: ${verdict} · ${r.damageSuccesses} ${damageTypeLabel} (${r.postSoakPool}d10)${min}`;
}

/** Spell attack result card. */
export function spellAttackSpec({ actorName, spellName, pool, successes, areaLabel, targetResults = [], damageTypeLabel, ignoresArmor }, t) {
  const lines = [
    actorName,
    kv(t("EX2E.Pool"), pool),
    kv(t("EX2E.Successes"), successes),
    areaLabel ?? "",
    ignoresArmor ? t("EX2E.SpellAttackIgnoresArmorNote") : "",
    ...targetResults.map(r => targetLine(r, damageTypeLabel, t)),
  ];
  if (!targetResults.length) lines.push(t("EX2E.SpellAttackNoTargets"));
  const anyHit = targetResults.some(r => r.hit && !r.hardnessStops);
  return {
    type: "sorcery.spellAttack", icon: "fa-solid fa-wand-sparkles",
    title: spellName, lines,
    state: targetResults.length ? (anyHit ? "success" : "failure") : null,
    payload: { successes, hits: targetResults.filter(r => r.hit).length, targets: targetResults.length },
  };
}

/** Thaumaturgy procedure result card. The effect text (rich HTML) stays on the procedure item. */
export function thaumaturgySpec({ procedureName, art, artDegree, attributeLabel, difficulty, successes, success, botch }, t) {
  const outcome = success ? t("EX2E.ThaummSuccess") : botch ? t("EX2E.ThaummBotch") : t("EX2E.ThaummFailure");
  return {
    type: "sorcery.thaumaturgy", icon: "fa-solid fa-mortar-pestle",
    title: procedureName,
    lines: [
      kv(t("EX2E.ThaummArt"), `${art} (${t("EX2E.ThaummDegree")} ${artDegree})`),
      kv(t("EX2E.Attribute"), attributeLabel),
      kv(t("EX2E.ThaummDifficulty"), difficulty),
      `${successes} ${t("EX2E.Successes")} · ${outcome}`,
    ],
    state: success ? "success" : botch ? "botch" : "failure",
    payload: { successes, success: !!success, botch: !!botch },
  };
}

/** Greater Sign activation card. `icon` is the bare Font Awesome name (fa-route). */
export function greaterSignSpec({ name, icon, actorName, actorId, itemId }, t) {
  return {
    type: "charm.greaterSign", family: "charm", icon: `fa-solid ${icon}`,
    title: name,
    lines: [actorName, t("EX2E.GreaterSignMotesSpent")],
    payload: { itemId, undo: { kind: "sign", record: { actorId, itemId } } },
  };
}
