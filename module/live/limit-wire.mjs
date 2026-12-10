// module/live/limit-wire.mjs
// Registers the ephemeral Limit Break and Act of Villainy step handlers. Called once from the ready phase, after wireLive().

import { LIMIT_STEP } from "./builders.mjs";
import { limitBreakHandler, villainyHandler } from "./limit-step-handlers.mjs";

export function wireLiveLimit() {
  const live = game.exalted2e?.live;
  if (!live?.registerStep) return;
  live.registerStep(LIMIT_STEP.BREAK, limitBreakHandler);
  live.registerStep(LIMIT_STEP.VILLAINY, villainyHandler);
}
