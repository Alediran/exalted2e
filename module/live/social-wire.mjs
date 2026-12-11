// module/live/social-wire.mjs
// Registers the ephemeral social step handlers. Called once from the ready phase, after wireLive().

import { SOCIAL_STEP } from "./builders.mjs";
import { socialDefendHandler, socialResolveHandler, socialDisbelieveHandler } from "./social-step-handlers.mjs";

export function wireLiveSocial() {
  const live = game.exalted2e?.live;
  if (!live?.registerStep) return;
  live.registerStep(SOCIAL_STEP.DEFEND,  socialDefendHandler);
  live.registerStep(SOCIAL_STEP.RESOLVE, socialResolveHandler);
  live.registerStep(SOCIAL_STEP.DISBELIEVE, socialDisbelieveHandler);
}
