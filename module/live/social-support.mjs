// module/live/social-support.mjs
// Pure. Decides whether one social attack can run as an ephemeral flow. Anything the flow does
// not port yet returns a reason, and the attack posts the normal chat card instead.

// Kill switch. On by default. Tests turn it off to check the card fallback.
let ready = true;
export const isSocialEphemeralReady = () => ready;
export const setSocialEphemeralReady = value => { ready = !!value; };

/**
 * @param {{ intent: string, attackerCharmKeywords?: string[] }} record  the social attack ledger
 * @param {{ hasTarget: boolean, defenderResponders: number }} ctx
 * @returns {{ supported: boolean, reasons: string[] }}
 */
export function ephemeralSocialSupport(record, ctx) {
  const reasons = [];
  if (!ready)                                                reasons.push("not-ready");
  if (record?.intent === "break-motivation")                 reasons.push("break-motivation");
  if ((record?.attackerCharmKeywords ?? []).includes("Illusion")) reasons.push("illusion");
  if (!ctx.hasTarget)                                        reasons.push("no-target");
  if (ctx.defenderResponders <= 0)                           reasons.push("no-responder");
  return { supported: reasons.length === 0, reasons };
}
