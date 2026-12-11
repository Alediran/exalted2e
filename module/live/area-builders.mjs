// module/live/area-builders.mjs
// Pure event builders for the ephemeral area attack (Phase 15, batch D). Same shape as the other
// builders: every function takes `{ flowId, audience, t }` and returns the fields for live.emit / live.ask.

export const AREA_STEP = Object.freeze({ RESIST: "area.resist", APPLY: "area.apply", TEMPLATE: "area.template" });

const ICON_AREA = "fa-solid fa-burst";
const skipChoice = t => ({ id: "skip", label: t("EX2E.LiveButtonSkipChoice") });

/** Toast: the area attack was rolled. `d` = { attackerName, weaponName, rawDamage, shape, targetCount, typeLabel? } */
export function areaAttackFields(d, { flowId, audience, t }) {
  return {
    flowId, family: "attack", type: "area.attack", audience,
    display: {
      title: t("EX2E.LiveAreaAttackTitle", { attacker: d.attackerName, weapon: d.weaponName }),
      lines: [
        t("EX2E.LiveAreaRawLine", { damage: d.rawDamage, type: d.typeLabel ?? "", shape: d.shape }),
        t("EX2E.LiveAreaTargetsLine", { count: d.targetCount }),
      ],
      icon: ICON_AREA,
    },
    payload: { rawDamage: d.rawDamage },
  };
}

/**
 * Modal for one target's owners and the GMs: roll the resist.
 * `d` = { target: { id, name }, attackerName, weaponName, areaResist: { pool, difficulty, effect } }
 */
export function areaResistPromptFields(d, { flowId, audience, t }) {
  const r = d.areaResist ?? {};
  const effectKey = r.effect === "reduce" ? "EX2E.AreaResistEffectReduce" : "EX2E.AreaResistEffectAvoid";
  return {
    flowId, family: "attack", type: "area.resist", audience,
    display: {
      title: t("EX2E.LiveAreaResistTitle", { target: d.target.name, weapon: d.weaponName }),
      lines: [
        t("EX2E.LiveAreaResistPoolLine", { pool: r.pool ?? "stamina+resistance", difficulty: r.difficulty ?? 1 }),
        t(effectKey),
      ],
      icon: ICON_AREA,
    },
    payload: { stepInput: { targetId: d.target.id, areaResist: d.areaResist } },
    prompt: {
      header: t("EX2E.LiveAreaResistHeader", { attacker: d.attackerName, weapon: d.weaponName, target: d.target.name }),
      step: AREA_STEP.RESIST,
      choices: [{ id: "roll", label: t("EX2E.AreaRollResist") }],
    },
  };
}

/**
 * Toast: one line per target. `d.results` = [{ id, name, passed, successes, noAnswer? }].
 * A target that did not answer counts as not resisted.
 */
export function areaResultFields(d, { flowId, audience, t }) {
  const line = r => r.noAnswer ? t("EX2E.LiveAreaLineNoAnswer", { target: r.name })
    : r.passed ? t("EX2E.LiveAreaLinePassed", { target: r.name, successes: r.successes })
    : t("EX2E.LiveAreaLineFailed", { target: r.name, successes: r.successes });
  return {
    flowId, family: "attack", type: "area.result", audience,
    display: { title: t("EX2E.LiveAreaResultTitle"), lines: d.results.map(line), icon: ICON_AREA },
    payload: { results: d.results.map(r => ({ id: r.id, passed: !!r.passed, successes: r.successes ?? 0 })) },
  };
}

/** Modal for one target's owners and the GMs: apply the final damage, or skip. `d` = { target, damage, damageType, typeLabel } */
export function areaApplyPromptFields(d, { flowId, audience, t }) {
  const vars = { target: d.target.name, damage: d.damage, type: d.typeLabel };
  return {
    flowId, family: "attack", type: "area.apply", audience,
    display: { title: t("EX2E.LiveAreaApplyTitle", vars), lines: [], icon: ICON_AREA },
    payload: { stepInput: { targetId: d.target.id, damage: d.damage, damageType: d.damageType } },
    prompt: {
      header: t("EX2E.LiveAreaApplyHeader", vars),
      step: AREA_STEP.APPLY,
      choices: [{ id: "apply", label: t("EX2E.LiveApplyChoice", { damage: d.damage, type: d.typeLabel }) }, skipChoice(t)],
    },
  };
}

/** Toast: damage was applied to one target. `d` = { targetId, targetName, damage, typeLabel, before } */
export function areaDamageFields(d, { flowId, audience, t }) {
  return {
    flowId, family: "attack", type: "area.damage", audience,
    display: {
      title: t("EX2E.LiveDamageApplied", { target: d.targetName, damage: d.damage, type: d.typeLabel }),
      lines: [], icon: "fa-solid fa-heart-crack",
    },
    payload: {
      damage: d.damage,
      ...(d.before && d.targetId ? { undo: { kind: "damage", targetId: d.targetId, targetName: d.targetName, before: d.before } } : {}),
    },
  };
}

/** GM-only modal at the end: remove the template Region or keep it. `d` = { regionId, attackerName, weaponName } */
export function areaTemplatePromptFields(d, { flowId, audience, t }) {
  return {
    flowId, family: "attack", type: "area.template", audience,
    display: { title: t("EX2E.LiveAreaTemplateTitle", { weapon: d.weaponName }), lines: [], icon: ICON_AREA },
    payload: { stepInput: { regionId: d.regionId } },
    prompt: {
      header: t("EX2E.LiveAreaTemplateHeader", { attacker: d.attackerName, weapon: d.weaponName }),
      step: AREA_STEP.TEMPLATE,
      choices: [{ id: "remove", label: t("EX2E.RemoveTemplate") }, { id: "keep", label: t("EX2E.LiveAreaTemplateKeep") }],
    },
  };
}

/** A plain toast for an area flow (cancelled, retry cap, missing, timed out, failed). */
export function areaNoticeFields(key, data, { flowId, audience, t }) {
  return {
    flowId, family: "attack", type: "area.notice", audience,
    display: { title: data ? t(key, data) : t(key), lines: [], icon: ICON_AREA },
    payload: {},
  };
}
