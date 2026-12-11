// module/live/gmpool-flow.mjs
// The ephemeral GM roll pool: one roll prompt per recipient (all asked at once), one GM board log entry
// updated in place after each valid roll, and a summary toast with the pass count when every prompt is done.
// Runs on the client of the user who confirmed the dialog, which owns the flow and validates every answer.
// Pure orchestration: every Foundry call comes in through `deps`.
//
// Parallel prompts: the result tracker keys results by flowId + step only, so each recipient gets its own
// sub-flow (`<flowId>:<userId>`), created through live.flows.create like any flow (same approach as the area flow).

import { canRecordPoolRoll, appendPoolRoll, maxPoolSuccesses } from "../helpers/gm-roll-pool.mjs";
import {
  GMPOOL_STEP, gmPoolPromptFields, gmPoolBoardFields, gmPoolSummaryFields, gmPoolNoticeFields, gmPoolRejectedFields,
} from "./gmpool-builders.mjs";

// A step that returns null is asked again. After this many tries that user is given up on.
export const GMPOOL_RETRY_CAP = 3;

/**
 * @param {object} deps  { live, t, selfId, recipients: [{ id, name }], audiences: { board },
 *   lookupActor(actorKey, userId) -> Promise<{ name, userOwnsActor, pool } | null> }
 * @param {{ record: object }} input  the card record: { description, traits, traitLabels, traitList, difficulty, actorIds?, rolls }
 */
export async function runGmPoolFlow(deps, { record: initial }) {
  const { live, t, audiences } = deps;
  const flow = live.flows.create({ ownerUserId: deps.selfId, family: "roll" });
  const flowId = flow.id;
  const subIds = [];
  const ctx = { flowId, audience: audiences.board, t };
  const toast = (key, data) => live.emit(gmPoolNoticeFields(key, data, ctx));
  let record = { ...initial, rolls: [...(initial.rolls ?? [])] };
  let board = null;
  let chain = Promise.resolve();
  // Rows and board updates are applied one at a time, so each update carries the rows of the one before it.
  const serial = fn => { const run = chain.then(fn); chain = run.catch(() => {}); return run; };
  const postBoard = async () => {
    const ev = await live.emit(gmPoolBoardFields({ ...record }, { ...ctx, boardId: board?.id ?? null }));
    if (!board && ev?.id) board = ev;
  };

  const subFlow = id => {
    const sid = `${flowId}:${id}`;
    live.flows.create({ ownerUserId: deps.selfId, family: "roll", id: sid });
    subIds.push(sid);
    return sid;
  };

  // Ask one user until the step gives a value. Returns { value } or { status, error? }.
  const askStep = async (sid, userId) => {
    for (let tries = 0; tries < GMPOOL_RETRY_CAP; tries++) {
      const answer = await live.ask(gmPoolPromptFields({
        description: record.description, traits: record.traits, traitList: record.traitList,
        difficulty: record.difficulty, actorIds: record.actorIds, rolls: record.rolls,
      }, { flowId: sid, audience: [userId], t }));
      if (answer.cancelled) return { status: "cancelled" };
      const res = await live.awaitResult(sid, GMPOOL_STEP.ROLL);
      live.clearClaim?.(sid);
      if (res.cancelled) return { status: "cancelled" };
      if (res.timedOut)  return { status: "timedOut" };
      if (res.error)     return { status: "error", error: res.error };
      const v = res.value ?? null;
      if (v?.missing)    return { status: "missing" };
      if (v) return { value: v };
      // null: nothing was rolled. Ask again.
    }
    return { status: "retryCap" };
  };

  // Validate one answer on this client and add the row. Returns true when a row was added.
  const accept = (user, v) => serial(async () => {
    const info = await deps.lookupActor?.(v.actorId, user.id) ?? null;
    const check = canRecordPoolRoll(record, {
      actorId: v.actorId, userOwnsActor: !!info?.userOwnsActor,
      successes: v.successes, maxSuccesses: maxPoolSuccesses(info?.pool ?? 0),
    });
    if (!check.ok) {
      await live.emit(gmPoolRejectedFields({ name: info?.name ?? user.name, reason: check.reason }, ctx));
      return false;
    }
    record = appendPoolRoll(record, { actorId: v.actorId, actorName: info.name, successes: v.successes });
    await postBoard();
    return true;
  });

  const recipients = deps.recipients ?? [];
  try {
    await serial(postBoard);
    await Promise.all(recipients.map(async user => {
      const step = await askStep(subFlow(user.id), user.id);
      if (step.status === "error")         await toast("EX2E.LiveStepFailed", { error: step.error });
      else if (step.status === "missing")  await toast("EX2E.LiveGmPoolMissing", { name: user.name });
      else if (step.status === "retryCap") await toast("EX2E.LiveGmPoolRetryCap", { name: user.name });
      else if (step.value) await accept(user, step.value);
      // cancelled and timedOut: no roll, no notice
    }));
    await live.emit(gmPoolSummaryFields({
      description: record.description, difficulty: record.difficulty, total: recipients.length,
      rolled: record.rolls.length, passes: record.rolls.filter(r => r.pass).length,
    }, ctx));
  } catch (err) {
    console.error("exalted2e | ephemeral GM pool flow failed", err);
    try { await toast("EX2E.LiveStepFailed", { error: String(err?.message ?? err) }); } catch { /* ignore */ }
  } finally {
    for (const id of subIds) live.flows.end(id);
    live.flows.end(flowId);
  }
}
