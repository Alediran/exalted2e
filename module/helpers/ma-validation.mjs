import { EX2E } from "../config.mjs";

export function canLearnCelestialMA(actor) {
  if (actor.system?.exaltType !== "terrestrial") return true;
  return actor.items.some(
    i => i.type === "charm" && i.system?.grantsCelestialMA === true
  );
}

export function canLearnSiderealMA(actor) {
  const access = EX2E.maAccessByExaltType?.[actor.system?.exaltType] ?? "";
  if (access !== "sidereal") return false;
  return actor.items.some(
    i => i.type === "charm"
      && i.system?.martialArtsTier === "celestial"
      && i.system?.grantsMastery === true
  );
}

export function isWeaponValidForStyle(weapon, styleName, actor) {
  if (!styleName) return true;

  if (actor?.effects?.some(e =>
    !e.disabled && e.flags?.exalted2e?.anyMAWeapon
  )) return true;

  const weaponStyles = weapon?.system?.martialArtsStyles ?? [];
  const styleNorm = styleName.toLowerCase();
  if (weaponStyles.some(s => s.toLowerCase() === styleNorm)) return true;

  const styleItem = _findStyleItem(styleName, actor);
  if (!styleItem) return true;

  const allowed = styleItem.system?.weapons ?? [];
  // The generated Unarmed Attacks weapon counts as "unarmed" in a style list.
  if (weapon?.flags?.exalted2e?.unarmed && allowed.some(w => w.toLowerCase() === "unarmed")) return true;
  const weaponName = (weapon?.name ?? "").toLowerCase();
  return allowed.some(w => w.toLowerCase() === weaponName);
}

export function canBypassMinAbility(actor, charm) {
  if (!charm.system?.keywords?.includes("Martial-ready")) return false;
  const ability = charm.system?.ability;
  if (!ability) return false;
  const abilityKey = String(ability).toLowerCase() === "martialarts" ? "martialArts" : ability;
  const abilData = actor.system?.abilities?.[abilityKey];
  return !!(abilData?.caste || abilData?.favored);
}

const ARMOR_RANK = { none: 0, light: 1, medium: 2, heavy: 3 };

/**
 * Weight class of an armor item from its base mobility penalty:
 * 0 is light, -1 is medium, -2 or worse is heavy.
 */
export function armorWeightClass(armor) {
  const pen = Number(armor?.system?.mobilityPenalty ?? 0);
  if (pen >= 0) return "light";
  if (pen === -1) return "medium";
  return "heavy";
}

/** True when armor of this weight class is allowed under a style limit. */
export function isArmorWithinLimit(weightClass, limit) {
  return (ARMOR_RANK[weightClass] ?? 0) <= (ARMOR_RANK[limit] ?? ARMOR_RANK.heavy);
}

/**
 * Equipped body armor that breaks a style's armor limit.
 * @param {Actor} actor
 * @param {string} [styleName] limit the check to one style, else every owned style
 * @returns {{style: string, limit: string, armor: string, weight: string}[]}
 */
export function armorViolations(actor, styleName = "") {
  const worn = (actor?.items?.filter ? actor.items : []).filter(
    i => i.type === "armor" && i.system?.equipped && (i.system?.slot ?? "armor") === "armor"
  );
  if (!worn.length) return [];
  const norm = styleName.toLowerCase();
  const styles = actor.items.filter(
    i => i.type === "martialartsstyle" && (!norm || i.name.toLowerCase() === norm)
  );
  const out = [];
  for (const style of styles) {
    const limit = style.system?.armor ?? "heavy";
    for (const a of worn) {
      const weight = armorWeightClass(a);
      if (!isArmorWithinLimit(weight, limit)) out.push({ style: style.name, limit, armor: a.name, weight });
    }
  }
  return out;
}

/** Warn the player about each armor and style pair that breaks a limit. */
export function warnArmorViolations(violations) {
  for (const v of violations) {
    ui.notifications.warn(game.i18n.format("EX2E.MAStyleArmorWarning", {
      style: v.style,
      armor: v.armor,
      weight: game.i18n.localize(`EX2E.MAStyleArmor_${v.weight}`),
      limit: game.i18n.localize(`EX2E.MAStyleArmor_${v.limit}`)
    }));
  }
}

function _findStyleItem(styleName, actor) {
  const norm = styleName.toLowerCase();
  return (
    actor?.items?.find(i => i.type === "martialartsstyle" && i.name.toLowerCase() === norm)
    ?? game?.items?.find(i => i.type === "martialartsstyle" && i.name.toLowerCase() === norm)
    ?? null
  );
}
