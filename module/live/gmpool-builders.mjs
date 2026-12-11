// module/live/gmpool-builders.mjs
// Pure event builders for the ephemeral GM roll pool (Phase 15, batch E). Every function takes
// `{ flowId, audience, t }` and returns the fields for live.emit / live.ask.

export const GMPOOL_STEP = Object.freeze({ ROLL: "gmpool.roll" });

const ICON = "fa-solid fa-dice-d10";

/**
 * Modal for one user: roll the pool.
 * `d` = { description, traits, traitList, difficulty, actorIds?, rolls? }
 */
export function gmPoolPromptFields(d, { flowId, audience, t }) {
  const vars = { description: d.description, traits: d.traitList, difficulty: d.difficulty };
  return {
    flowId, family: "roll", type: "gmpool.roll", audience,
    display: {
      title: t("EX2E.LiveGmPoolPromptTitle", vars),
      lines: [t("EX2E.LiveGmPoolTraitsLine", vars), t("EX2E.LiveGmPoolDifficultyLine", vars)],
      icon: ICON,
    },
    payload: { stepInput: { description: d.description, traits: d.traits, actorIds: d.actorIds, rolls: d.rolls ?? [] } },
    prompt: {
      header: t("EX2E.LiveGmPoolPromptHeader", vars),
      step: GMPOOL_STEP.ROLL,
      choices: [{ id: "roll", label: t("EX2E.LiveGmPoolRollChoice") }],
    },
  };
}

/**
 * The GM board. The first call creates the log entry; a call with `boardId` (the first event id) replaces
 * its title and lines in place. Always carries the FULL current rows. `d.rolls` = [{ actorName, successes, pass }].
 */
export function gmPoolBoardFields(d, { flowId, audience, t, boardId = null }) {
  const row = r => t(r.pass ? "EX2E.LiveGmPoolRowPass" : "EX2E.LiveGmPoolRowFail", { name: r.actorName, successes: r.successes });
  const rolls = d.rolls ?? [];
  return {
    flowId, family: "roll", type: "gmpool.board", audience,
    display: {
      title: t("EX2E.LiveGmPoolBoardTitle", { description: d.description, difficulty: d.difficulty }),
      lines: rolls.length ? rolls.map(row) : [t("EX2E.LiveGmPoolBoardWaiting")],
      icon: ICON,
    },
    payload: boardId ? { boardId } : {},
  };
}

/** Final toast with the pass count. `d` = { description, passes, rolled, total, difficulty } */
export function gmPoolSummaryFields(d, { flowId, audience, t }) {
  return {
    flowId, family: "roll", type: "gmpool.summary", audience,
    display: {
      title: t("EX2E.LiveGmPoolSummaryTitle", { description: d.description }),
      lines: [t("EX2E.LiveGmPoolSummaryLine", { passes: d.passes, rolled: d.rolled, total: d.total, difficulty: d.difficulty })],
      icon: ICON,
    },
    payload: { passes: d.passes, rolled: d.rolled, total: d.total },
  };
}

/** A plain toast for the flow (retry cap, missing, failed). */
export function gmPoolNoticeFields(key, data, { flowId, audience, t }) {
  return {
    flowId, family: "roll", type: "gmpool.notice", audience,
    display: { title: data ? t(key, data) : t(key), lines: [], icon: ICON },
    payload: {},
  };
}

const REASON_KEYS = {
  "already-rolled": "EX2E.LiveGmPoolReasonAlreadyRolled",
  "not-listed": "EX2E.LiveGmPoolReasonNotListed",
  "not-owner": "EX2E.LiveGmPoolReasonNotOwner",
  "bad-successes": "EX2E.LiveGmPoolReasonBadSuccesses",
};

/** Toast: an answer was refused and no row was added. `d` = { name, reason } */
export function gmPoolRejectedFields(d, ctx) {
  return gmPoolNoticeFields(REASON_KEYS[d.reason] ?? "EX2E.LiveGmPoolReasonOther", { name: d.name }, ctx);
}
