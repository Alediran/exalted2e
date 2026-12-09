// module/combat/third-excellency.mjs
// Shared Third Excellency steps for attacks (Step 4 attacker reroll, Step 5 defender DV bump).
// Used by the chat-card buttons and the ephemeral attack flow. None of these spend resources:
// callers pay the cost with charm.activateCharm() first.

import { countSuccesses } from "../rolls/dice-math.mjs";

/** The actor's Third Excellency charm for one ability key, or undefined. */
export function findThirdExcCharm(actor, abilityKey) {
  return actor?.items?.find(c =>
    c.type === "charm" &&
    c.system?.excellency === "third" &&
    c.system?.ability === abilityKey
  );
}

/** Re-tally a dice array in place. Returns { dice, successes, botch }. */
export function recomputeDiceStats(dice) {
  const { rawSuccesses, ones, details } = countSuccesses(dice);
  // Preserve object identity in the caller's array by mutating each element
  // with the fresh tally's succs/cls values.
  dice.forEach((d, i) => {
    d.succs = details[i].succs;
    d.cls   = details[i].cls;
  });
  return {
    dice,
    successes: Math.max(0, rawSuccesses),
    botch:     rawSuccesses <= 0 && ones > 0
  };
}

/**
 * Reroll every die that failed (face < 7).
 * @returns {Promise<{ newAttack: object, roll: Roll|null }>} roll is null when nothing failed.
 */
export async function rerollAttackFailures(attack) {
  const newDice = attack.dice.map(d => ({ ...d }));
  const failIdxs = newDice
    .map((d, i) => (d.face < 7 ? i : -1))
    .filter(i => i >= 0);

  let roll = null;
  if (failIdxs.length > 0) {
    roll = new Roll(`${failIdxs.length}d10`);
    await roll.evaluate();
    const faces = roll.terms[0].results.map(r => r.result);
    failIdxs.forEach((idx, i) => { newDice[idx].face = faces[i]; });
  }

  const { dice, successes, botch } = recomputeDiceStats(newDice);
  return {
    newAttack: { ...attack, dice, successes, botch, thirdExcUsedByAttacker: true },
    roll
  };
}

/** Add floor(ability / 2) to the committed DV. The ability is `attack.defenderExcKey`. */
export function bumpDefenderDV(attack, defenderActor) {
  const sys = defenderActor?.system;
  const key = attack.defenderExcKey;
  const abilityValue = sys?.attributes?.[key]?.value
                    ?? sys?.abilities?.[key]?.value
                    ?? 0;
  const dvBonus = Math.floor(abilityValue / 2);
  return {
    ...attack,
    defense: { ...attack.defense, dv: (attack.defense?.dv ?? 0) + dvBonus },
    thirdExcUsedByDefender: true
  };
}
