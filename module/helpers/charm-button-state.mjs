// module/helpers/charm-button-state.mjs
// Pure state for the charm row activate button. No Foundry globals, no imports.
// The sheet context prep gathers the inputs and localizes the reason keys.
//
// Mirrors the gates in ExaltedItem#activateCharm that can be read without side effects.
// Left to the click handler (not computed here): native-only Martial Arts style gate (needs a
// world setting), soft prerequisites (warn only), Form-type swap confirm, XP confirm, variable
// (per-unit / tiered / surcharge) mote costs, willpower and health costs.

/**
 * @param {object} i
 * @param {string}   [i.duration]          system.duration
 * @param {string[]} [i.keywords]          system.keywords
 * @param {boolean}  [i.active]            system.active
 * @param {boolean}  [i.isSubmodule]
 * @param {boolean}  [i.effectivelyActive] submodule parent chain is active
 * @param {boolean}  [i.parentInstalled]   false when a submodule's parent is not installed
 * @param {string}   [i.charmType]         system.charmType ("permanent" submodules show no button)
 * @param {object|null} [i.cost]           parseCostFormula() result
 * @param {number|null} [i.availableMotes] spendable motes, null = unknown (skip afford check)
 * @param {boolean}  [i.inCombat]          combat started
 * @param {boolean}  [i.isActorsTurn]      the actor is the current combatant
 * @param {boolean}  [i.shaped]            actor has the "shaped" status
 * @param {boolean}  [i.voidCreature]      actor is a creature of Void
 * @param {boolean}  [i.inTraining]        charm is in the training ledger
 * @param {boolean}  [i.incompatibleOwned] an owned charm is incompatible with this one
 * @param {number}   [i.minBreeding]
 * @param {number}   [i.breeding]
 * @param {{personal?:number, peripheral?:number}|null} [i.committed] committedMotes flag
 */
export function computeCharmButtonState(i = {}) {
  const keywords    = i.keywords ?? [];
  const duration    = i.duration ?? "";
  const toggleable  = duration !== "instant" && duration !== "permanent";
  const stackable   = toggleable && keywords.includes("Stackable");
  const permanent   = duration === "permanent" || i.charmType === "permanent";
  const active      = !!i.active;

  let kind = "toggle";
  if (permanent) kind = "permanent";
  else if (duration === "instant") kind = "instant";
  else if (stackable) kind = "stackable";

  // A sustained charm that is on can always be switched off; gates only apply to turning on.
  const turningOff = kind === "toggle" && active;

  const committedPersonal   = Number(i.committed?.personal)   || 0;
  const committedPeripheral = Number(i.committed?.peripheral) || 0;
  const committedTotal      = active ? committedPersonal + committedPeripheral : 0;

  const out = {
    kind, active,
    locked: false, lockReason: null,
    cannotAfford: false, missing: 0,
    blocked: false, blockReason: null,
    committedTotal,
    committedPersonal:   committedTotal ? committedPersonal   : 0,
    committedPeripheral: committedTotal ? committedPeripheral : 0
  };
  if (kind === "permanent") return out;

  if (i.isSubmodule && !i.effectivelyActive && !turningOff) {
    out.locked = true;
    out.lockReason = i.parentInstalled === false ? "parentNotInstalled" : "submoduleInactive";
    return out;
  }
  if (turningOff) return out;

  if (keywords.includes("Action-Only") && i.inCombat && !i.isActorsTurn) {
    out.blocked = true; out.blockReason = "actionOnly";
  } else if (keywords.includes("ShapedOnly") && !i.shaped) {
    out.blocked = true; out.blockReason = "shapedOnly";
  } else if (keywords.includes("Axiomatic") && i.voidCreature) {
    out.blocked = true; out.blockReason = "axiomatic";
  } else if (i.inTraining) {
    out.blocked = true; out.blockReason = "training";
  } else if (i.incompatibleOwned) {
    out.blocked = true; out.blockReason = "incompatible";
  } else if ((i.minBreeding ?? 0) > 0 && (i.breeding ?? 0) < i.minBreeding) {
    out.blocked = true; out.blockReason = "breeding";
  }

  // Fixed mote cost only. Variable or surcharge costs are priced at click time.
  const cost = i.cost;
  if (cost && !cost.moteVar && !cost.surcharge && typeof i.availableMotes === "number") {
    const need = Number(cost.motes) || 0;
    if (need > i.availableMotes) {
      out.cannotAfford = true;
      out.missing = need - i.availableMotes;
    }
  }
  return out;
}

const BLOCK_KEYS = {
  actionOnly:   "EX2E.CharmBtnBlockedActionOnly",
  shapedOnly:   "EX2E.CharmBtnBlockedShapedOnly",
  axiomatic:    "EX2E.CharmBtnBlockedAxiomatic",
  training:     "EX2E.CharmBtnBlockedTraining",
  incompatible: "EX2E.CharmBtnBlockedIncompatible",
  breeding:     "EX2E.CharmBtnBlockedBreeding"
};

/**
 * Add the text and icon the template needs to a computed state.
 * @param {object} state  computeCharmButtonState() result
 * @param {{localize:(k:string)=>string, format:(k:string,d:object)=>string}} i18n
 */
export function presentCharmButtonState(state, i18n) {
  let icon, tooltip;
  if (state.kind === "permanent") {
    icon = "fa-solid fa-infinity";
    tooltip = i18n.localize("EX2E.CharmBtnPermanent");
  } else if (state.locked) {
    icon = "fa-solid fa-lock";
    tooltip = i18n.localize(state.lockReason === "parentNotInstalled"
      ? "EX2E.SubmoduleParentNotInstalled" : "EX2E.SubmoduleNotActive");
  } else {
    if (state.kind === "instant")        icon = "fa-solid fa-wand-sparkles";
    else if (state.kind === "stackable") icon = "fa-solid fa-layer-group";
    else icon = state.active ? "fa-solid fa-fire" : "fa-regular fa-circle";

    if (state.blocked)           tooltip = i18n.localize(BLOCK_KEYS[state.blockReason]);
    else if (state.cannotAfford) tooltip = i18n.format("EX2E.CharmBtnCannotAfford", { missing: state.missing });
    else if (state.kind === "instant")   tooltip = i18n.localize("EX2E.CharmBtnInstant");
    else if (state.kind === "stackable") tooltip = i18n.localize("EX2E.CharmBtnStackable");
    else tooltip = i18n.localize(state.active ? "EX2E.DeactivateCharm" : "EX2E.ActivateCharm");
  }
  return {
    ...state,
    icon,
    tooltip,
    ariaDisabled: !state.locked && (state.cannotAfford || state.blocked),
    commitTooltip: state.committedTotal
      ? i18n.format("EX2E.CharmCommitted", { personal: state.committedPersonal, peripheral: state.committedPeripheral })
      : ""
  };
}
