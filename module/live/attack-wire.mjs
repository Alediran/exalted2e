// module/live/attack-wire.mjs
// Registers the ephemeral attack step handlers. Called once from the ready phase, after wireLive().

import { ATTACK_STEP } from "./builders.mjs";
import { defendHandler, thirdAttackerHandler, thirdDefenderHandler, counterattackHandler, postSoakHandler, damageHandler, applyHandler, knockdownHandler } from "./attack-step-handlers.mjs";

export function wireLiveAttack() {
  const live = game.exalted2e?.live;
  if (!live?.registerStep) return;
  live.registerStep(ATTACK_STEP.DEFEND,    defendHandler);
  live.registerStep(ATTACK_STEP.THIRD_ATTACKER, thirdAttackerHandler);
  live.registerStep(ATTACK_STEP.THIRD_DEFENDER, thirdDefenderHandler);
  live.registerStep(ATTACK_STEP.COUNTERATTACK, counterattackHandler);
  live.registerStep(ATTACK_STEP.POST_SOAK, postSoakHandler);
  live.registerStep(ATTACK_STEP.DAMAGE,    damageHandler);
  live.registerStep(ATTACK_STEP.APPLY,     applyHandler);
  live.registerStep(ATTACK_STEP.KNOCKDOWN, knockdownHandler);
}
