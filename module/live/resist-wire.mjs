// module/live/resist-wire.mjs
// Registers the ephemeral resist step handlers. Called once from the ready phase, after wireLive().

import { RESIST_STEP } from "./builders.mjs";
import { statusResistHandler, hazardResistHandler } from "./resist-step-handlers.mjs";

export function wireLiveResist() {
  const live = game.exalted2e?.live;
  if (!live?.registerStep) return;
  live.registerStep(RESIST_STEP.STATUS, statusResistHandler);
  live.registerStep(RESIST_STEP.HAZARD, hazardResistHandler);
}
