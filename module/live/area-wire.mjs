// module/live/area-wire.mjs
// Registers the ephemeral area step handlers. Called once from the ready phase, after wireLive().

import { AREA_STEP } from "./area-builders.mjs";
import { areaResistHandler, areaApplyHandler, areaTemplateHandler } from "./area-step-handlers.mjs";

export function wireLiveArea() {
  const live = game.exalted2e?.live;
  if (!live?.registerStep) return;
  live.registerStep(AREA_STEP.RESIST,   areaResistHandler);
  live.registerStep(AREA_STEP.APPLY,    areaApplyHandler);
  live.registerStep(AREA_STEP.TEMPLATE, areaTemplateHandler);
}
