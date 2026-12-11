// module/live/gmpool-wire.mjs
// Registers the ephemeral GM roll pool step handler. Called once from the ready phase, after wireLive().

import { GMPOOL_STEP } from "./gmpool-builders.mjs";
import { gmPoolRollHandler } from "./gmpool-step-handlers.mjs";

export function wireLiveGmPool() {
  const live = game.exalted2e?.live;
  if (!live?.registerStep) return;
  live.registerStep(GMPOOL_STEP.ROLL, gmPoolRollHandler);
}
