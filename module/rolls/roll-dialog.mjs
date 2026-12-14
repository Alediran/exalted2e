import { refreshPips } from "../helpers/pip-track.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/**
 * Fold the `mi-{keyword}-{aeId}` checkbox entries of the roll-dialog form into
 * a dice penalty (Emotion effects accepted) and a Willpower cost + effect list
 * (Compel/Servitude effects resisted). Entries that are unchecked, malformed,
 * unknown, or whose keyword does not match the effect are ignored.
 *
 * @param {object} data     FormDataExtended output
 * @param {Array}  effects  [{ id, keyword, penaltyMinor?, wpCostPerResist? }]
 * @returns {{ mentalInfluencePenalty: number, wpToResist: number, resistedEffectIds: string[] }}
 */
export function parseMentalInfluenceSelections(data, effects) {
  let mentalInfluencePenalty = 0;
  let wpToResist             = 0;
  const resistedEffectIds    = [];
  for (const [key, value] of Object.entries(data ?? {})) {
    if (!key.startsWith("mi-") || !value) continue;
    // key format: "mi-{keyword}-{aeId}"  (keyword has no hyphens: Emotion/Compel/Servitude)
    const dashIdx = key.indexOf("-", 3);               // first "-" after "mi-"
    const keyword = key.slice(3, dashIdx);
    const aeId    = key.slice(dashIdx + 1);
    const ae = (effects ?? []).find(e => e.id === aeId);
    if (!ae || ae.keyword !== keyword) continue;
    if (keyword === "Emotion") {
      mentalInfluencePenalty += ae.penaltyMinor ?? 1;
    } else {
      wpToResist += ae.wpCostPerResist ?? 1;
      resistedEffectIds.push(ae.id);
    }
  }
  return { mentalInfluencePenalty, wpToResist, resistedEffectIds };
}

/**
 * Build the visible pool line, e.g. "Dexterity 3 + Melee 5 + Specialty 1 = 9 dice".
 * Zero parts are omitted (except attribute and ability). A non-zero penalty
 * is shown last, with its sign.
 *
 * @param {object} p  { attrLabel, attrValue, abilityLabel, abilityValue, specBonus,
 *                      perceptionBonus, penalty, total }
 * @param {object} [i18n]  localize/format provider (defaults to game.i18n)
 */
export function buildPoolLine(p, i18n = game.i18n) {
  const parts = [`${p.attrLabel} ${p.attrValue}`];
  if (p.perceptionBonus) parts.push(`${i18n.localize("EX2E.RollPerceptionBonus")} ${p.perceptionBonus}`);
  parts.push(`${p.abilityLabel} ${p.abilityValue}`);
  if (p.specBonus) parts.push(`${i18n.localize("EX2E.Specialty")} ${p.specBonus}`);
  let text = parts.join(" + ");
  if (p.penalty) {
    text += ` ${p.penalty < 0 ? "-" : "+"} ${Math.abs(p.penalty)} (${i18n.localize("EX2E.RollPoolPenalty")})`;
  }
  return i18n.format("EX2E.RollPoolLine", {
    parts: text,
    total: p.total,
    unit:  i18n.localize(p.total === 1 ? "EX2E.Die" : "EX2E.Dice")
  });
}

/**
 * RollDialog – A pre-roll configuration dialog letting players set:
 *   - stunt bonus (0-3)
 *   - mote cost and pool
 *   - attribute selector (updates pool dynamically)
 *   - First / Second / Third Excellency (shown only when the actor owns the charm)
 *
 * Uses data-action="confirmRoll" instead of a form submit button to avoid
 * the browser's default GET navigation behaviour inside <dialog> elements.
 */
export class RollDialog extends HandlebarsApplicationMixin(ApplicationV2) {

  static DEFAULT_OPTIONS = {
    id:      "ex2e-roll-dialog",
    classes: ["exalted2e", "roll-dialog"],
    position: { width: 360, height: "auto" },
    window: {
      title:     "EX2E.RollDialogTitle",
      resizable: false
    },
    actions: {
      confirmRoll: RollDialog.#onConfirmRoll
    }
  };

  static PARTS = {
    form: {
      template: "systems/exalted2e/templates/dialog/roll-dialog.hbs"
    }
  };

  constructor(options = {}, resolve) {
    super(options);
    this._resolve  = resolve;
    this._resolved = false;
    this._data     = {
      pool:                options.pool                ?? 1,
      flavor:              options.flavor              ?? "",
      stunt:               options.stunt               ?? 0,
      advancesMotivation:  options.advancesMotivation  ?? false,
      rewardKind:          options.rewardKind          ?? "motes",
      moteCost:            options.moteCost            ?? 0,
      moteType:            options.moteType            ?? "peripheral",
      actorName:           options.actorName           ?? "",
      attribute:           options.attribute           ?? "",
      attributeChoices:    options.attributeChoices    ?? [],
      attributeValues:     options.attributeValues     ?? {},
      abilityValue:        options.abilityValue        ?? 0,
      specialties:         options.specialties         ?? [],
      // Excellency
      excellency:          options.excellency          ?? { first: false, second: false, third: false },
      excellencyPerAttr:   options.excellencyPerAttr   ?? null,
      isAttrBased:         options.isAttrBased         ?? false,
      firstExcMax:         options.firstExcMax         ?? 0,
      secondExcMax:        options.secondExcMax        ?? 0,
      firstExcMaxPerAttr:  options.firstExcMaxPerAttr  ?? null,
      secondExcMaxPerAttr: options.secondExcMaxPerAttr ?? null,
      // Optional per-attribute dice-pool modifier, applied on top of the
      // attribute + ability + specialty math. External penalties (Prone,
      // future status effects) land here so the displayed pool tracks
      // whichever attribute the user picks in the dialog.
      poolPenaltyByAttr:   options.poolPenaltyByAttr   ?? null,
      clarityInfo:         options.clarityInfo         ?? null,
      virtues:             options.virtues             ?? null,
      firstExcCostPerDie:   options.firstExcCostPerDie   ?? 1,
      secondExcCostPerSucc: options.secondExcCostPerSucc ?? 2,
      mentalInfluenceEffects: options.mentalInfluenceEffects ?? [],
      essenceFlowActive:    options.essenceFlowActive    ?? false,
      masteryDiscount:      options.masteryDiscount      ?? 0,
      perceptionBonus:      options.perceptionBonus      ?? 0,
      // Ability dropdown (open only when abilityChoices is non-empty)
      abilityChoices:       options.abilityChoices       ?? [],
      ability:              options.ability              ?? "",
      basisByAbility:       options.basisByAbility       ?? {},
      abilityLabel:         options.abilityLabel         ?? "",
      abilityRaw:           options.abilityRaw           ?? options.abilityValue ?? 0,
      rideCapped:           options.rideCapped           ?? false,
      rideVal:              options.rideVal              ?? 0,
    };
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    return {
      ...context,
      ...this._data,
      stuntChoices: {
        0: game.i18n.localize("EX2E.NoStunt"),
        1: game.i18n.localize("EX2E.Stunt1"),
        2: game.i18n.localize("EX2E.Stunt2"),
        3: game.i18n.localize("EX2E.Stunt3")
      },
      moteTypeChoices: {
        personal:   game.i18n.localize("EX2E.MotesPersonal"),
        peripheral: game.i18n.localize("EX2E.MotesPeripheral")
      },
      virtueChoices: this._data.virtues
        ? Object.entries(this._data.virtues)
            .map(([key, v]) => ({
              key,
              label:   game.i18n.localize(`EX2E.Virtue${key.charAt(0).toUpperCase() + key.slice(1)}`),
              current: v.current ?? 0,
              rating:  v.value   ?? 0
            }))
            .filter(v => v.rating > 0)
        : []
    };
  }

  _onRender(context, options) {
    const el = this.element;

    const attrSelect      = el.querySelector("[name='attribute']");
    const poolHidden      = el.querySelector("[name='pool']");
    const specialtyInput  = el.querySelector("[name='specialty']");
    const specChipsEl     = el.querySelector(".roll-specialty-chips");
    const moteCostInput   = el.querySelector("[name='moteCost']");
    const stuntSelect     = el.querySelector("[name='stunt']");
    const firstHidden     = el.querySelector("[name='firstExcDice']");
    const secondHidden    = el.querySelector("[name='secondExcSucc']");
    const thirdExcCheck   = el.querySelector("[name='useThirdExc']");
    const totalCostEl     = el.querySelector(".exc-total-cost");
    const firstPipTrack   = el.querySelector(".exc-pip-track[data-exc='first']");
    const secondPipTrack  = el.querySelector(".exc-pip-track[data-exc='second']");
    const motivationRow   = el.querySelector(".stunt-motivation-row");
    const rewardPrefRow   = el.querySelector(".stunt-reward-pref-row");
    const abilitySelect   = el.querySelector("[name='ability']");
    const flavorInput     = el.querySelector("[name='flavor']");
    const poolLineEl      = el.querySelector(".roll-pool-line");
    const rideNoticeEl    = el.querySelector(".roll-ride-notice");
    const specGroupEl     = el.querySelector(".roll-specialty-group");

    let currentFirstExcMax  = this._data.firstExcMax;
    let currentSecondExcMax = this._data.secondExcMax;
    let currentDefaultFlavor = this._data.flavor;
    let flavorDirty = false;
    flavorInput?.addEventListener("input", () => { flavorDirty = true; });
    // Enter in the description field rolls once; stop the native form submit.
    flavorInput?.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      RollDialog.#onConfirmRoll.call(this, e, flavorInput);
    });

    // ── Stunt sub-fields ─────────────────────────────────────────────────
    const updateStuntFields = () => {
      const v = parseInt(stuntSelect?.value) || 0;
      if (motivationRow) motivationRow.style.display = v >= 1 ? "" : "none";
      if (rewardPrefRow) rewardPrefRow.style.display = v >= 2 ? "" : "none";
      // Essence Flow (Solar Errata): stunt rating added to bonus-dice cap
      if (this._data.essenceFlowActive) {
        currentFirstExcMax = this._data.firstExcMax + v;
        enforceExcCap();
      }
    };
    stuntSelect?.addEventListener("change", updateStuntFields);

    // ── Excellency enforcement ───────────────────────────────────────────
    const enforceExcMutualExclusion = () => {
      if (!thirdExcCheck) return;
      if (thirdExcCheck.checked) {
        if (firstHidden)  firstHidden.value  = "0";
        if (secondHidden) secondHidden.value = "0";
      }
      const firstDice  = parseInt(firstHidden?.value)  || 0;
      const secondDice = parseInt(secondHidden?.value) || 0;
      thirdExcCheck.disabled = firstDice > 0 || secondDice > 0;
    };

    const enforceExcCap = () => {
      const firstVal  = parseInt(firstHidden?.value)  || 0;
      const secondVal = (parseInt(secondHidden?.value) || 0) * 2;
      const secondAllowed = Math.min(currentSecondExcMax, Math.floor((currentFirstExcMax - firstVal) / 2));
      const firstAllowed  = Math.min(currentFirstExcMax,  currentFirstExcMax - secondVal);
      const excEnabled    = !thirdExcCheck?.checked;
      refreshPips(firstPipTrack,  firstHidden,  Math.max(0, firstAllowed),  excEnabled);
      refreshPips(secondPipTrack, secondHidden, Math.max(0, secondAllowed), excEnabled);
      // Clamp hidden values if they now exceed the allowed max
      if (firstVal  > firstAllowed  && firstHidden)  firstHidden.value  = Math.max(0, firstAllowed);
      if ((parseInt(secondHidden?.value) || 0) > secondAllowed && secondHidden)
        secondHidden.value = Math.max(0, secondAllowed);
    };

    const updateTotal = () => {
      enforceExcMutualExclusion();
      enforceExcCap();
      if (!totalCostEl) return;
      const base       = parseInt(moteCostInput?.value)  || 0;
      const firstDice  = parseInt(firstHidden?.value)    || 0;
      const secondSucc = parseInt(secondHidden?.value)   || 0;
      const firstCost  = firstDice  * (this._data.firstExcCostPerDie   ?? 1);
      const secondCost = secondSucc * (this._data.secondExcCostPerSucc ?? 2);
      const thirdCost  = thirdExcCheck?.checked ? 4 : 0;
      const excCost    = Math.max(0, firstCost + secondCost + thirdCost - (this._data.masteryDiscount ?? 0));
      totalCostEl.textContent = base + excCost + ' m';
    };

    // ── Pip click handlers for excellencies ──────────────────────────────
    firstPipTrack?.addEventListener("click", (e) => {
      const pip = e.target.closest(".exc-pip");
      if (!pip) return;
      const v = parseInt(pip.dataset.value);
      const current = parseInt(firstHidden?.value) || 0;
      firstHidden.value = current === v ? 0 : v;
      updateTotal();
    });
    secondPipTrack?.addEventListener("click", (e) => {
      const pip = e.target.closest(".exc-pip");
      if (!pip) return;
      const v = parseInt(pip.dataset.value);
      const current = parseInt(secondHidden?.value) || 0;
      secondHidden.value = current === v ? 0 : v;
      updateTotal();
    });

    // ── Pool / attribute updates ─────────────────────────────────────────
    const refreshPoolLine = (p) => {
      if (poolLineEl) poolLineEl.textContent = buildPoolLine(p);
      if (rideNoticeEl) {
        const capped = !!this._data.rideCapped;
        rideNoticeEl.hidden = !capped;
        rideNoticeEl.textContent = capped
          ? game.i18n.format("EX2E.RollRideNotice", {
              ability: this._data.abilityLabel, raw: this._data.abilityRaw, ride: this._data.rideVal })
          : "";
      }
    };

    const updatePool = () => {
      const attr       = attrSelect ? attrSelect.value : this._data.attribute;
      const attrVal    = this._data.attributeValues?.[attr] ?? 0;
      const specIdx    = parseInt(specialtyInput?.value);
      const specBonus  = (!isNaN(specIdx) && this._data.specialties[specIdx])
        ? (this._data.specialties[specIdx].value ?? 1) : 0;
      const extPenalty = this._data.poolPenaltyByAttr?.[attr] ?? 0;
      const percBonus  = attr === "perception" ? (this._data.perceptionBonus ?? 0) : 0;
      const newPool    = Math.max(0, attrVal + percBonus + this._data.abilityValue + specBonus + extPenalty);
      if (poolHidden && attrSelect) poolHidden.value = newPool;
      refreshPoolLine({
        attrLabel: this._data.attributeChoices?.find(c => c.value === attr)?.label ?? attr,
        attrValue: attrVal, perceptionBonus: percBonus,
        abilityLabel: this._data.abilityLabel, abilityValue: this._data.abilityValue,
        specBonus, penalty: extPenalty, total: newPool
      });
      if (!attrSelect) return;

      if (this._data.isAttrBased) {
        const exc = this._data.excellencyPerAttr?.[attr] ?? {};
        const firstSec  = el.querySelector(".exc-first-section");
        const secondSec = el.querySelector(".exc-second-section");
        const thirdSec  = el.querySelector(".exc-third-section");
        if (firstSec)  firstSec.style.display  = exc.first  ? "" : "none";
        if (secondSec) secondSec.style.display = exc.second ? "" : "none";
        if (thirdSec)  thirdSec.style.display  = exc.third  ? "" : "none";
        currentFirstExcMax  = this._data.firstExcMaxPerAttr?.[attr]  ?? 0;
        currentSecondExcMax = this._data.secondExcMaxPerAttr?.[attr] ?? 0;
        if (firstHidden)  firstHidden.value  = 0;
        if (secondHidden) secondHidden.value = 0;
      }
      updateTotal();
    };

    // ── Ability dropdown ─────────────────────────────────────────────────
    // Specialty chips: single pick, clicking the active chip clears it.
    const setSpecialty = (idx) => {
      if (specialtyInput) specialtyInput.value = idx;
      for (const chip of Array.from(specChipsEl?.children ?? [])) {
        const on = idx !== "" && chip.dataset.index === idx;
        chip.classList.toggle("is-active", on);
        chip.setAttribute("aria-pressed", String(on));
      }
    };
    specChipsEl?.addEventListener("click", (e) => {
      const chip = e.target?.closest?.(".ex2e-chip");
      if (!chip) return;
      const idx = chip.dataset.index;
      setSpecialty(specialtyInput?.value === idx ? "" : idx);
      updatePool();
    });

    const rebuildSpecialties = (list) => {
      if (specGroupEl) specGroupEl.style.display = list.length ? "" : "none";
      if (specialtyInput) specialtyInput.value = "";
      if (!specChipsEl) return;
      const doc = specChipsEl.ownerDocument ?? document;
      const chips = list.map((spec, i) => {
        const chip = doc.createElement("button");
        chip.type = "button";
        chip.className = "ex2e-chip";
        chip.dataset.index = String(i);
        chip.setAttribute("aria-pressed", "false");
        chip.textContent = `${spec.name} +${spec.value ?? 1}`;
        return chip;
      });
      specChipsEl.replaceChildren(...chips);
    };

    const applyAbility = (key) => {
      const b = this._data.basisByAbility?.[key];
      if (!b) return;
      Object.assign(this._data, {
        ability:             key,
        abilityValue:        b.abilityValue ?? 0,
        abilityLabel:        b.abilityLabel ?? "",
        abilityRaw:          b.abilityRaw ?? b.abilityValue ?? 0,
        rideCapped:          !!b.rideCapped,
        rideVal:             b.rideVal ?? 0,
        specialties:         b.specialties ?? [],
        poolPenaltyByAttr:   b.poolPenaltyByAttr ?? null,
        excellency:          b.excellency ?? { first: false, second: false, third: false },
        firstExcMax:         b.firstExcMax ?? 0,
        secondExcMax:        b.secondExcMax ?? 0,
        firstExcMaxPerAttr:  b.firstExcMaxPerAttr ?? null,
        secondExcMaxPerAttr: b.secondExcMaxPerAttr ?? null,
        essenceFlowActive:   !!b.essenceFlowActive,
        masteryDiscount:     b.masteryDiscount ?? 0,
      });
      rebuildSpecialties(this._data.specialties);
      if (!this._data.isAttrBased) {
        const exc = this._data.excellency;
        const firstSec  = el.querySelector(".exc-first-section");
        const secondSec = el.querySelector(".exc-second-section");
        const thirdSec  = el.querySelector(".exc-third-section");
        if (firstSec)  firstSec.style.display  = exc.first  ? "" : "none";
        if (secondSec) secondSec.style.display = exc.second ? "" : "none";
        if (thirdSec)  thirdSec.style.display  = exc.third  ? "" : "none";
        currentFirstExcMax  = this._data.firstExcMax;
        currentSecondExcMax = this._data.secondExcMax;
      }
      if (firstHidden)  firstHidden.value  = 0;
      if (secondHidden) secondHidden.value = 0;
      if (thirdExcCheck) thirdExcCheck.checked = false;
      // Flavor follows the ability only while the user has not typed their own.
      if (flavorInput && b.defaultFlavor && !flavorDirty && flavorInput.value === currentDefaultFlavor) {
        flavorInput.value = b.defaultFlavor;
      }
      if (b.defaultFlavor) currentDefaultFlavor = b.defaultFlavor;
      updateStuntFields();   // re-applies the Essence Flow bonus to the new cap
      updatePool();          // pool, line, notice, caps and total
    };
    abilitySelect?.addEventListener("change", () => applyAbility(abilitySelect.value));

    attrSelect?.addEventListener("change", updatePool);
    moteCostInput?.addEventListener("input", updateTotal);
    thirdExcCheck?.addEventListener("change", updateTotal);
    // Initial stunt sync runs here (not at its definition) because with Essence
    // Flow it calls enforceExcCap, a const declared further down (TDZ otherwise).
    updateStuntFields();
    updateTotal();
    {
      const attr0 = attrSelect?.value ?? this._data.attribute;
      refreshPoolLine({
        attrLabel: this._data.attributeChoices?.find(c => c.value === attr0)?.label ?? attr0,
        attrValue: this._data.attributeValues?.[attr0] ?? 0,
        perceptionBonus: attr0 === "perception" ? (this._data.perceptionBonus ?? 0) : 0,
        abilityLabel: this._data.abilityLabel, abilityValue: this._data.abilityValue,
        specBonus: 0,
        penalty: this._data.poolPenaltyByAttr?.[attr0] ?? 0,
        total: parseInt(poolHidden?.value) || this._data.pool
      });
    }

    // ── Virtue channel ───────────────────────────────────────────────────
    const virtueSelectRow = el.querySelector(".virtue-select-row");
    const updateVirtueMode = () => {
      const checked = el.querySelector("[name='virtueChannelMode']:checked")?.value ?? "none";
      if (virtueSelectRow) virtueSelectRow.style.display = checked === "dice" ? "" : "none";
    };
    el.querySelectorAll("[name='virtueChannelMode']").forEach(r => r.addEventListener("change", updateVirtueMode));
    updateVirtueMode();
  }

  /** Called when the Roll button is clicked via data-action="confirmRoll". */
  static #onConfirmRoll(event, target) {
    if (this._resolved) return;
    const form = this.element.querySelector("form");
    const fd   = new foundry.applications.ux.FormDataExtended(form);
    const data = fd.object;

    const firstExcDice  = parseInt(data.firstExcDice)  || 0;
    const secondExcSucc = parseInt(data.secondExcSucc) || 0;
    const useThirdExc   = !!data.useThirdExc;
    const baseMotes     = parseInt(data.moteCost)       || 0;

    // ── Mental influence selections ──────────────────────────────────────
    const { mentalInfluencePenalty, wpToResist, resistedEffectIds } =
      parseMentalInfluenceSelections(data, this._data.mentalInfluenceEffects);

    this._resolved = true;
    this._resolve({
      pool:               parseInt(data.pool)     || this._data.pool,
      attribute:          data.attribute          || this._data.attribute,
      flavor:             data.flavor             || this._data.flavor,
      stunt:              parseInt(data.stunt)    || 0,
      advancesMotivation: !!data.stuntAdvancesMotivation,
      rewardKind:         data.stuntRewardKind === "willpower" ? "willpower" : "motes",
      moteCost:           baseMotes,
      moteType:           data.moteType           || "peripheral",
      specialty:          (() => {
        const idx = parseInt(data.specialty);
        return (!isNaN(idx) && this._data.specialties[idx]) ? this._data.specialties[idx] : null;
      })(),
      firstExcDice,
      secondExcSucc,
      useThirdExc,
      virtueChannelMode: data.virtueChannelMode || "none",
      virtueChannel:     data.virtueChannelMode === "dice" ? (data.virtueChannel || null) : null,
      mentalInfluencePenalty,
      wpToResist,
      resistedEffectIds,
      // Only when the dropdown was open; otherwise the caller keeps its own ability.
      ...(form?.querySelector?.("[name='ability']") && data.ability ? { ability: data.ability } : {}),
    });
    this.close();
  }

  _onClose(options) {
    // Only resolve null if the dialog was dismissed without confirming
    if (!this._resolved) this._resolve(null);
  }

  /**
   * Static factory – shows the dialog and returns the configured roll data,
   * or null if the user cancelled.
   */
  static async prompt(options = {}) {
    return new Promise(resolve => {
      const dialog = new RollDialog(options, resolve);
      dialog.render({ force: true });
    });
  }
}
