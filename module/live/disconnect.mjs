// module/live/disconnect.mjs
// Pure. What to clean up when a user leaves.

/**
 * @param {{ userId: string,
 *           modals: Array<{ id: string, event: { ownerId: string, flowId: string } }>,
 *           claims: Map<string, string> }} p  claims maps flowId to the user who answered its open step
 * @returns {{ removePromptIds: string[], cancelFlowIds: string[] }}
 */
export function planDisconnect({ userId, modals, claims }) {
  const removePromptIds = modals.filter(m => m.event?.ownerId === userId).map(m => m.id);
  const cancelFlowIds = [...claims].filter(([, who]) => who === userId).map(([flowId]) => flowId);
  return { removePromptIds, cancelFlowIds };
}
