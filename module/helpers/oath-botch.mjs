// module/helpers/oath-botch.mjs
/**
 * Whether a chat message gets the GM "Oath Botch (N)" button: only roll
 * messages, and never the curse card the button itself posts.
 * Pure — takes any message-like object ({ isRoll, flags }).
 */
export function isOathBotchEligible(message) {
  if (!message?.isRoll) return false;
  return message.flags?.exalted2e?.oathBotchApplied == null;
}
