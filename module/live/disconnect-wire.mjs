// module/live/disconnect-wire.mjs
// Foundry-only. Cleans up when a user leaves the world, so no prompt waits for someone who is gone.

import { planDisconnect } from "./disconnect.mjs";

/** flowId -> user who answered its open step. Filled on the flow owner's client only. */
export const claimedBy = new Map();

/** Called by wireLive when a prompt closes with an answer. Only the flow owner's client has the flow. */
export function recordClaim(live, body) {
  if (!body?.flowId || !body.answeredBy || body.cancelled) return;
  if (live.flows.get(body.flowId)) claimedBy.set(body.flowId, body.answeredBy);
}

/** Called when a flow ends or its step returns. */
export function clearClaim(flowId) { claimedBy.delete(flowId); }

/** Runs the plan for a user who left. Exported so Quench can call it without a real logout. */
export function handleUserLeft(live, user) {
  const plan = planDisconnect({ userId: user.id, modals: live.modals.all(), claims: claimedBy });
  for (const promptId of plan.removePromptIds) live.modals.remove(promptId);
  if (plan.removePromptIds.length) {
    live.toasts.push({ id: `left-${user.id}-${Date.now()}`, title: game.i18n.format("EX2E.LiveOwnerLeft", { name: user.name }), lines: [], icon: "", family: "system" });
  }
  for (const flowId of plan.cancelFlowIds) {
    claimedBy.delete(flowId);
    live.cancelFlow(flowId);
    live.toasts.push({ id: `left-${flowId}`, title: game.i18n.format("EX2E.LiveResponderLeft", { name: user.name }), lines: [], icon: "", family: "system" });
  }
  // The leaving user also owned flows on other clients: drop the local record of them.
  live.flows.cancelByOwner(user.id);
  return plan;
}
