/**
 * Pure roll-basis math for the attribute + ability roll (no Foundry globals
 * at import time). Moved out of ExaltedRoll.rollAttributeAbility unchanged.
 */
import { EX2E } from "../config.mjs";
import { computeRideCappedAbility } from "./mounted-combat.mjs";
import { getMasteryDiscount } from "./charm-passive-math.mjs";

const SOCIAL_ABILITIES = new Set(["presence", "performance", "bureaucracy", "investigation"]);

/**
 * @param {object} actor
 * @param {string} attribute  Starting attribute (may be falsy)
 * @param {string} ability    Ability key
 * @param {object} [options]  { effectiveAbilityValue, specialtyValue }
 * @returns {object} basis (keys only, no localized strings)
 */
export function computeRollBasis(actor, attribute, ability, options = {}) {
  const sys = actor.system;

  // Resolve the starting attribute: argument -> ability's defaultAttribute -> "dexterity"
  const defaultAttr = attribute || sys.abilities[ability]?.defaultAttribute || "dexterity";
  const abilityRaw = options.effectiveAbilityValue ?? sys.abilities[ability]?.value ?? 0;
  let abilVal = abilityRaw;

  // Ride cap: when mounted, no combat ability may exceed Ride.
  let rideCapped = false;
  const rideVal = sys.abilities?.ride?.value ?? 0;
  if (ability !== "ride") {
    if (actor.flags?.exalted2e?.mountedOn) {
      abilVal = computeRideCappedAbility(abilVal, rideVal);
      rideCapped = abilVal < abilityRaw;
    }
  }
  const attrVal    = sys.attributes[defaultAttr]?.value ?? 0;
  // Character essence is a { value, max } object; accept a plain number too (older data).
  const essenceVal = Number(sys.essence?.value ?? sys.essence) || 0;
  // Base pool: raw attribute + ability, before any penalties.
  const rawPool = attrVal + abilVal
    + (defaultAttr === "perception" ? (sys.bonuses?.perceptionBonus ?? 0) : 0);

  const physicalKeys = new Set(Object.keys(EX2E.attributes.physical));
  const internalPhysicalPenalty = actor.internalPenaltyFor?.("physical") ?? 0;
  const woundPenalty = Number(sys.health?.woundPenalty) || 0;
  const poolPenaltyByAttr = Object.fromEntries(
    Object.entries(
      Object.assign({}, ...Object.values(EX2E.attributes))
    ).map(([k]) => [k, (physicalKeys.has(k) ? -internalPhysicalPenalty : 0) + woundPenalty])
  );
  // Clarity penalties for Alchemical actors
  const clarityMods = sys.clarityModifiers ?? {};
  const mentalAttrKeys = new Set(Object.keys(EX2E.attributes.mental ?? {}));
  if (sys.exaltType === "alchemical") {
    if (SOCIAL_ABILITIES.has(ability) && clarityMods.socialPenalty > 0) {
      for (const k of Object.keys(poolPenaltyByAttr)) {
        poolPenaltyByAttr[k] = (poolPenaltyByAttr[k] ?? 0) - clarityMods.socialPenalty;
      }
    }
    if (clarityMods.mentalBonus > 0) {
      for (const k of mentalAttrKeys) {
        if (k in poolPenaltyByAttr) poolPenaltyByAttr[k] = (poolPenaltyByAttr[k] ?? 0) + clarityMods.mentalBonus;
      }
    }
  }
  const pool = Math.max(0, rawPool + (poolPenaltyByAttr[defaultAttr] ?? 0));

  // Specialties for the ability (filter entries with no name)
  const specialties = (sys.abilities[ability]?.specialties ?? []).filter(s => s?.name?.trim());
  const selectedSpecialtyVal = options.specialtyValue ?? specialties[0]?.value ?? 0;

  // Flat attribute key list and value map
  const attributeKeys = Object.entries(EX2E.attributes).flatMap(([, group]) => Object.keys(group));
  const attributeValues = Object.fromEntries(
    attributeKeys.map(k => [k, sys.attributes[k]?.value ?? 0])
  );

  // Excellency detection. Lunars and Alchemicals use Attribute-keyed Excellencies.
  const exaltType   = sys.exaltType ?? "";
  const isAttrBased = ["lunar", "alchemical"].includes(exaltType);
  const allCharms   = actor.items.filter(i => i.type === "charm");

  const detectExc = (key) => ({
    first:  allCharms.some(c => c.system.excellency === "first"  && c.system.ability === key),
    second: allCharms.some(c => c.system.excellency === "second" && c.system.ability === key),
    third:  allCharms.some(c => c.system.excellency === "third"  && c.system.ability === key)
  });

  const excellencyPerAttr = isAttrBased
    ? Object.fromEntries(attributeKeys.map(k => [k, detectExc(k)]))
    : null;

  const excellency = isAttrBased ? detectExc(defaultAttr) : detectExc(ability);

  if (exaltType === "mortal") {
    excellency.first  = false;
    excellency.second = false;
    excellency.third  = false;
  }

  // Max caps: 1st = key rating, 2nd = floor(key/2)
  let keyVal = 0;
  switch (exaltType) {
    case "alchemical":
    case "lunar":
      keyVal = attrVal;
      break;
    case "sidereal":
      keyVal = essenceVal;
      break;
    case "terrestrial":
      keyVal = abilVal + selectedSpecialtyVal;
      break;
    case "solar":
    case "abyssal":
    case "infernal":
      keyVal = attrVal + abilVal;
      break;
    case "mortal":
      keyVal = 0;
      break;
    default:
      keyVal = attrVal + abilVal;
      break;
  }

  const firstExcMax  = keyVal;
  const secondExcMax = Math.floor(keyVal / 2);

  // Essence Flow (Solar Errata): detected per-roll; attr-based types don't use it.
  const essenceFlowActive = !isAttrBased
    && allCharms.some(c => c.system.essenceFlow === true && c.system.ability === ability);

  const masteryDiscount = isAttrBased ? 0 : getMasteryDiscount(actor, ability);

  const firstExcMaxPerAttr  = isAttrBased
    ? Object.fromEntries(attributeKeys.map(k => [k, attributeValues[k] ?? 0]))
    : null;
  const secondExcMaxPerAttr = isAttrBased
    ? Object.fromEntries(attributeKeys.map(k => [k, Math.ceil((attributeValues[k] ?? 0) / 2)]))
    : null;

  return {
    defaultAttr,
    abilityValue: abilVal,
    abilityRaw,
    rideCapped,
    rideVal,
    attributeValue: attrVal,
    attributeValues,
    rawPool,
    pool,
    poolPenaltyByAttr,
    specialties,
    selectedSpecialtyVal,
    excellency,
    excellencyPerAttr,
    isAttrBased,
    firstExcMax,
    secondExcMax,
    firstExcMaxPerAttr,
    secondExcMaxPerAttr,
    essenceFlowActive,
    masteryDiscount,
    clarityMods,
    defaultFlavor: `${defaultAttr} + ${ability}`
  };
}

/**
 * Parse a dropdown choice key. "craft:base" / "craft:2" carry a craft variant.
 * @param {string} key
 * @returns {{ability: string, variant: (string|null)}}
 */
export function parseAbilityChoice(key) {
  const s = String(key ?? "");
  const i = s.indexOf(":");
  if (i < 0) return { ability: s, variant: null };
  return { ability: s.slice(0, i), variant: s.slice(i + 1) || null };
}

/** Composite choice key for the initial call. */
export function initialAbilityChoiceKey(ability, craftVariant) {
  if (ability !== "craft" || craftVariant === undefined || craftVariant === null || craftVariant === "") {
    return ability;
  }
  return `craft:${craftVariant}`;
}

/**
 * Build the dropdown entries: all abilities, with craft replaced by the base
 * craft entry plus one entry per variant (characters only).
 * @param {object} actor
 * @param {(key:string)=>string} labelFor  Localizes an ability key
 * @param {string[]} [abilityKeys]         Defaults to EX2E.abilities
 * @param {string} [craftFallback]         Localized "Craft"
 * @returns {{value:string,label:string}[]}
 */
export function buildAbilityChoices(actor, labelFor, abilityKeys = EX2E.abilities, craftFallback) {
  const out = [];
  for (const key of abilityKeys) {
    if (key !== "craft") {
      out.push({ value: key, label: labelFor(key) });
      continue;
    }
    const craftLabel = craftFallback ?? labelFor("craft");
    const craft = actor.system?.abilities?.craft;
    if (actor.type !== "character") {
      out.push({ value: "craft", label: craftLabel });
      continue;
    }
    out.push({ value: "craft:base", label: craft?.name ? `${craftLabel}: ${craft.name}` : craftLabel });
    (craft?.variants ?? []).forEach((v, i) => {
      out.push({ value: `craft:${i}`, label: `${craftLabel}: ${v?.name || craftLabel}` });
    });
  }
  return out;
}

/**
 * Basis for every dropdown choice.
 * @returns {Object<string, object>} value -> basis (+ abilityLabel)
 */
export function buildBasisByAbility(actor, attribute, choices) {
  const craft = actor.system?.abilities?.craft;
  const map = {};
  for (const { value, label } of choices) {
    const { ability, variant } = parseAbilityChoice(value);
    let opts = {};
    if (ability === "craft" && variant === "base") opts = { effectiveAbilityValue: craft?.value ?? 0 };
    else if (ability === "craft" && variant !== null) {
      opts = { effectiveAbilityValue: craft?.variants?.[Number(variant)]?.value ?? 0 };
    }
    const b = computeRollBasis(actor, attribute, ability, opts);
    map[value] = {
      abilityLabel: label,
      abilityValue: b.abilityValue,
      abilityRaw: b.abilityRaw,
      rideCapped: b.rideCapped,
      rideVal: b.rideVal,
      pool: b.pool,
      poolPenaltyByAttr: b.poolPenaltyByAttr,
      specialties: b.specialties,
      excellency: b.excellency,
      firstExcMax: b.firstExcMax,
      secondExcMax: b.secondExcMax,
      firstExcMaxPerAttr: b.firstExcMaxPerAttr,
      secondExcMaxPerAttr: b.secondExcMaxPerAttr,
      essenceFlowActive: b.essenceFlowActive,
      masteryDiscount: b.masteryDiscount,
      defaultFlavor: b.defaultFlavor
    };
  }
  return map;
}
