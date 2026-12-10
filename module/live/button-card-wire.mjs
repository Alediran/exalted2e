// module/live/button-card-wire.mjs
// Registers the ephemeral button card step handlers (DB flux, Gremlin Syndrome, Flurry). Called once from the ready phase, after wireLive().

import { BTN_STEP } from "./builders.mjs";
import { fluxHandler, gremlinHandler, flurryHandler } from "./button-card-handlers.mjs";

export function wireLiveButtonCards() {
  const live = game.exalted2e?.live;
  if (!live?.registerStep) return;
  live.registerStep(BTN_STEP.FLUX, fluxHandler);
  live.registerStep(BTN_STEP.GREMLIN, gremlinHandler);
  live.registerStep(BTN_STEP.FLURRY, flurryHandler);
}
