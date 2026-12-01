import { sweep }              from "../_helpers/cleanup.mjs";
import { assertTestWorld }    from "../_helpers/world.mjs";
import { createTempCharacter } from "../_helpers/actors.mjs";

import { FormulaBuilderDialog }    from "../../../module/dialogs/formula-builder-dialog.mjs";
import { GmRollPoolDialog }        from "../../../module/dialogs/gm-roll-pool-dialog.mjs";
import { ResplendentParadoxDialog } from "../../../module/dialogs/resplendent-paradox-dialog.mjs";
import { AddSpecialtyDialog }      from "../../../module/dialogs/add-specialty-dialog.mjs";
import { ComboCharmPickerDialog }  from "../../../module/dialogs/combo-charm-picker-dialog.mjs";
import { GiftPickerDialog }        from "../../../module/dialogs/gift-picker-dialog.mjs";
import { CounterattackDialog }     from "../../../module/dialogs/counterattack-dialog.mjs";
import { CoordinationDialog }      from "../../../module/dialogs/coordination-dialog.mjs";
import { PurchaseConfirmDialog }   from "../../../module/dialogs/purchase-confirm-dialog.mjs";
import { FlurryDeclarationDialog } from "../../../module/dialogs/flurry-declaration-dialog.mjs";
import { ShapeshiftDialog }        from "../../../module/dialogs/shapeshift-dialog.mjs";
import { CooperativeCharmDialog }  from "../../../module/dialogs/cooperative-charm-dialog.mjs";
import { CountermagicDialog }      from "../../../module/dialogs/countermagic-dialog.mjs";
import { PermissionsConfigDialog } from "../../../module/dialogs/permissions-config-dialog.mjs";
import { XpCostsConfigDialog }     from "../../../module/dialogs/xp-costs-config-dialog.mjs";
import { AnimaColorDialog }        from "../../../module/dialogs/anima-color-dialog.mjs";
import { DestinyCreationDialog }   from "../../../module/dialogs/destiny-creation-dialog.mjs";
import { EruptionAllocationDialog } from "../../../module/dialogs/eruption-allocation-dialog.mjs";
import { VirtueFlawPickerDialog }  from "../../../module/dialogs/virtueflaw-picker-dialog.mjs";
import { MansePowerPickerDialog }  from "../../../module/dialogs/manse-power-picker-dialog.mjs";
import { RESPLENDENT_PARADOX_TRIGGERS } from "../../../module/combat/resplendent-paradox.mjs";
import { coordinationPool, coordinationDifficulty } from "../../../module/rolls/coordination-math.mjs";
import { PERMISSION_KEY_ORDER } from "../../../module/helpers/permissions-defaults.mjs";
import { XP_COST_DEFAULTS, XP_COST_EXALT_ORDER } from "../../../module/helpers/xp-cost-defaults.mjs";
import { getAnimaPalette } from "../../../module/config.mjs";
import { waitFor } from "../_helpers/wait.mjs";

const q   = (el, sel) => el.querySelector(sel);
const qa  = (el, sel) => [...el.querySelectorAll(sel)];
const txt = (n) => (n?.textContent ?? "").replace(/\s+/g, " ").trim();

/** Assert a landmark selector exists in the rendered dialog and return it. */
function need(assert, el, sel, label) {
  const node = q(el, sel);
  assert.ok(node, `[DLG] ${label}: missing landmark ${sel}`);
  return node;
}

/** Assert `action` is registered in the dialog's actions AND a button in the DOM triggers it. */
function actionButton(assert, el, dlg, action, label) {
  assert.equal(typeof dlg.options.actions?.[action], "function",
    `[DLG] ${label}: action "${action}" is not registered in DEFAULT_OPTIONS.actions`);
  return need(assert, el, `button[data-action="${action}"]`, label);
}

/**
 * Render a constructed dialog, assert its localized window title, run the
 * per-dialog landmark `checks(el, dlg)`, then always close it and assert it
 * left `foundry.applications.instances`.
 */
async function smokeRender(dlg, assert, label, { titleKey = null, checks = null } = {}) {
  try {
    await dlg.render(true);
    await waitFor(() => dlg.rendered && !!dlg.element);
    const el = dlg.element;
    assert.ok(el, `[DLG] ${label} rendered an element`);
    if (titleKey) {
      const expected = game.i18n.localize(titleKey);
      assert.notEqual(expected, titleKey, `[DLG] ${label}: title key ${titleKey} is not localized`);
      assert.equal(txt(q(el, ".window-title")), expected, `[DLG] ${label}: window title`);
    }
    if (checks) await checks(el, dlg);
  } finally {
    await dlg.close();
  }
  assert.ok(!foundry.applications.instances.has(dlg.id),
    `[DLG] ${label}: still registered in foundry.applications.instances after close()`);
}

export function registerDialogShells(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Dialog shells (render)", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    // ── Bucket A: options-bag dialogs, no actor needed ──────────────────────
    // Fails if: the dialog's window title is not EX2E.FormulaBuilder, the formula input does not
    // carry the constructor formula, the header drops the field name, the token palette loses
    // buttons (9 attributes + every EX2E.abilities entry + 2 other + 6 operators + 5 functions),
    // or the insertToken/clear/confirm/cancel buttons are missing or unregistered; or close()
    // leaves the dialog in foundry.applications.instances.
    it("[UI-DIALOGS-01] formula-builder renders", async () => {
      const EX = game.exalted2e.EX2E;
      await smokeRender(new FormulaBuilderDialog({ formula: "@str", fieldName: "Q Field" }, () => {}), assert, "formula-builder", {
        titleKey: "EX2E.FormulaBuilder",
        checks: (el, dlg) => {
          assert.equal(need(assert, el, "input[name='formula']", "formula-builder").value, "@str");
          assert.equal(txt(q(el, ".formula-header strong")), "Q Field");
          assert.equal(txt(q(el, ".formula-preview-value")), "—", "no actor -> preview placeholder");
          const tokens = qa(el, "button[data-action='insertToken']");
          assert.equal(tokens.length, 9 + EX.abilities.length + 2 + 6 + 5, "token palette size");
          assert.ok(tokens.some(b => b.dataset.token === "@essence.value"), "@essence.value token");
          for (const a of ["insertToken", "clear", "confirm", "cancel"]) actionButton(assert, el, dlg, a, "formula-builder");
        }
      });
    });
    // Fails if: the window title is not EX2E.GmRollPool, the description/difficulty inputs lose the
    // constructor values, the trait checkbox list is not attributes + abilities + Essence/Willpower +
    // virtues (derived from EX2E), or the confirm/cancel buttons are missing or unregistered;
    // or close() leaves the dialog registered.
    it("[UI-DIALOGS-02] gm-roll-pool renders", async () => {
      const EX = game.exalted2e.EX2E;
      await smokeRender(new GmRollPoolDialog({ description: "Q pool desc", difficulty: 7 }, () => {}), assert, "gm-roll-pool", {
        titleKey: "EX2E.GmRollPool",
        checks: (el, dlg) => {
          assert.equal(need(assert, el, "input[name='description']", "gm-roll-pool").value, "Q pool desc");
          assert.equal(need(assert, el, "input[name='difficulty']", "gm-roll-pool").value, "7");
          const attrCount = Object.values(EX.attributes).reduce((n, g) => n + Object.keys(g).length, 0);
          const expected  = attrCount + EX.abilities.length + 2 + Object.keys(EX.virtues).length;
          assert.equal(qa(el, "input[type='checkbox'][name='traits']").length, expected, "trait checkbox count");
          for (const a of ["confirm", "cancel"]) actionButton(assert, el, dlg, a, "gm-roll-pool");
        }
      });
    });
    // Fails if: the window title is not EX2E.ResplendentParadoxRoll, a RESPLENDENT_PARADOX_TRIGGERS
    // row (checkbox named by key + localized label) is missing, the burning-anima preselect
    // (wearingIdentity + anima "burning") does not check exactly anima_burning, or the rollParadox
    // button is missing or unregistered; or close() leaves the dialog registered.
    it("[UI-DIALOGS-03] resplendent-paradox renders", async () => {
      await smokeRender(new ResplendentParadoxDialog({ anima: "burning", wearingIdentity: true }, () => {}), assert, "resplendent-paradox", {
        titleKey: "EX2E.ResplendentParadoxRoll",
        checks: (el, dlg) => {
          for (const t of RESPLENDENT_PARADOX_TRIGGERS) {
            const box = need(assert, el, `input[type='checkbox'][name='${t.key}']`, "resplendent-paradox");
            assert.ok(txt(box.closest("label")).includes(game.i18n.localize(t.labelKey)), `row label for ${t.key}`);
          }
          const checked = qa(el, "input[type='checkbox']:checked").map(b => b.name);
          assert.deepEqual(checked, ["anima_burning"], "only the burning-anima trigger is preselected");
          actionButton(assert, el, dlg, "rollParadox", "resplendent-paradox");
        }
      });
    });
    // Fails if: the window title is not EX2E.AddSpecialty, the ability <select> does not list the
    // supplied {value,label} options, the specialtyName input is missing, or the confirmAdd button
    // is missing or unregistered; or close() leaves the dialog registered.
    it("[UI-DIALOGS-04] add-specialty renders", async () => {
      await smokeRender(new AddSpecialtyDialog({ abilities: [{ value: "melee", label: "Q Melee" }] }, () => {}), assert, "add-specialty", {
        titleKey: "EX2E.AddSpecialty",
        checks: (el, dlg) => {
          const opts = qa(el, "select[name='ability'] option");
          assert.equal(opts.length, 1, "one ability option");
          assert.equal(opts[0].value, "melee");
          assert.equal(txt(opts[0]), "Q Melee");
          need(assert, el, "input[name='specialtyName']", "add-specialty");
          actionButton(assert, el, dlg, "confirmAdd", "add-specialty");
        }
      });
    });
    // Fails if: the window title is not EX2E.ComboPickerTitle, a candidate does not render as a
    // checkbox named "uid:<uid>" with its charm name, the empty-state message wrongly shows, or the
    // confirmPick button is missing, unregistered or disabled despite candidates; or close()
    // leaves the dialog registered.
    it("[UI-DIALOGS-05] combo-charm-picker renders", async () => {
      const candidates = [
        { uid: "q-uid-a", name: "Q Combo Charm A", img: "icons/svg/mystery-man.svg" },
        { uid: "q-uid-b", name: "Q Combo Charm B", img: "icons/svg/mystery-man.svg" }
      ];
      await smokeRender(new ComboCharmPickerDialog({ candidates }, () => {}), assert, "combo-charm-picker", {
        titleKey: "EX2E.ComboPickerTitle",
        checks: (el, dlg) => {
          for (const c of candidates) {
            const box = need(assert, el, `input[type='checkbox'][name='uid:${c.uid}']`, "combo-charm-picker");
            assert.equal(txt(box.closest("label")), c.name);
          }
          assert.equal(qa(el, "input[type='checkbox'][name^='uid:']").length, 2);
          assert.equal(q(el, ".empty-msg"), null, "empty-state must not show with candidates");
          assert.equal(actionButton(assert, el, dlg, "confirmPick", "combo-charm-picker").disabled, false);
        }
      });
    });
    // Fails if: the window title is not EX2E.GiftPickerTitle, a gift does not render as an
    // "id:<id>" checkbox with its name, the running total does not start at baseCost (5) or does not
    // add 2 per ticked gift (7), the essenceMax cap (1) does not disable the unticked gift, or the
    // confirmGifts/skipGifts buttons are missing or unregistered; or close() leaves it registered.
    it("[UI-DIALOGS-06] gift-picker renders", async () => {
      const gifts = [
        { id: "qg1", name: "Q Gift One", img: "icons/svg/mystery-man.svg" },
        { id: "qg2", name: "Q Gift Two", img: "icons/svg/mystery-man.svg" }
      ];
      await smokeRender(new GiftPickerDialog({ gifts, baseCost: 5, essenceMax: 1 }, () => {}), assert, "gift-picker", {
        titleKey: "EX2E.GiftPickerTitle",
        checks: (el, dlg) => {
          const one = need(assert, el, "input[name='id:qg1'][data-gift-check]", "gift-picker");
          const two = need(assert, el, "input[name='id:qg2'][data-gift-check]", "gift-picker");
          assert.equal(txt(one.closest("label")).includes("Q Gift One"), true);
          assert.equal(txt(two.closest("label")).includes("Q Gift Two"), true);
          assert.equal(txt(need(assert, el, "#gift-total-motes", "gift-picker")), "5", "initial total = baseCost");
          assert.equal(one.disabled || two.disabled, false, "nothing disabled before any tick");
          one.checked = true;
          one.dispatchEvent(new Event("change"));
          assert.equal(txt(q(el, "#gift-total-motes")), "7", "total = base + 2 per gift");
          assert.equal(two.disabled, true, "essenceMax=1 disables the other gift");
          for (const a of ["confirmGifts", "skipGifts"]) actionButton(assert, el, dlg, a, "gift-picker");
        }
      });
    });
    // Fails if: the window title is not EX2E.CounterattackDialogTitle, the prompt drops the target
    // name, the charm radio (value = charm id, first one checked) or its name/cost label is missing,
    // the weaponMode <select> loses its "<weaponId>::<modeIndex>" option, or the confirm/cancel
    // buttons are missing or unregistered; or close() leaves the dialog registered.
    it("[UI-DIALOGS-07] counterattack renders", async () => {
      const charms = [{ id: "qc1", name: "Q Counter Charm", system: { cost: { formula: "3m" } } }];
      const weaponModes = [{ weaponId: "qw1", modeIndex: 0, label: "Q Sword (melee)" }];
      await smokeRender(new CounterattackDialog({ charms, weaponModes, targetName: "Q Target" }, () => {}), assert, "counterattack", {
        titleKey: "EX2E.CounterattackDialogTitle",
        checks: (el, dlg) => {
          assert.ok(txt(q(el, ".counterattack-instruction")).includes("Q Target"), "target name in prompt");
          const radio = need(assert, el, "input[type='radio'][name='charmId']", "counterattack");
          assert.equal(radio.value, "qc1");
          assert.equal(radio.checked, true, "first charm preselected");
          assert.equal(txt(q(el, ".charm-name")), "Q Counter Charm");
          assert.equal(txt(q(el, ".charm-cost")), "3m");
          const opt = need(assert, el, "select[name='weaponMode'] option", "counterattack");
          assert.equal(opt.value, "qw1::0");
          assert.equal(txt(opt), "Q Sword (melee)");
          for (const a of ["confirm", "cancel"]) actionButton(assert, el, dlg, a, "counterattack");
        }
      });
    });
    // Fails if: the window title is not EX2E.CoordinatedAttack, the coordinator name, the
    // participants input (3) or the difficulty/pool displays (coordinationDifficulty/coordinationPool)
    // are wrong, the confirm button is not disabled while no target is picked, or the
    // confirmCoordination/pickTarget buttons are missing or unregistered; or close() leaves it registered.
    it("[UI-DIALOGS-08] coordination renders", async () => {
      const coordinator = await createTempCharacter({ name: "Q-DLG-coord" });
      await smokeRender(new CoordinationDialog({ coordinator, participants: 3 }, () => {}), assert, "coordination", {
        titleKey: "EX2E.CoordinatedAttack",
        checks: (el, dlg) => {
          assert.ok(txt(el).includes("Q-DLG-coord"), "coordinator name rendered");
          assert.equal(need(assert, el, "input[name='participants']", "coordination").value, "3");
          assert.equal(need(assert, el, "input[name='pool']", "coordination").value, String(coordinationPool(coordinator.system)));
          assert.equal(txt(q(el, ".difficulty-display")), String(coordinationDifficulty(3)));
          assert.equal(actionButton(assert, el, dlg, "confirmCoordination", "coordination").disabled, true, "no target -> confirm disabled");
          actionButton(assert, el, dlg, "pickTarget", "coordination");
        }
      });
    });
    // Fails if: the window title is not EX2E.PurchaseConfirmTitle, the trait label / "old → new" change
    // text, the xpCost (4) or note inputs lose their initial values, the stub hint is missing, the
    // overdraft warning's hidden state disagrees with entered-vs-available XP, the GM-only bypass button
    // does not track game.user.isGM, or the confirmPurchase button is missing/unregistered; or close()
    // leaves the dialog registered.
    it("[UI-DIALOGS-09] purchase-confirm renders", async () => {
      const actor = await createTempCharacter({ name: "Q-DLG-purchase" });
      const change = { traitLabel: "Q Trait", oldValue: 2, newValue: 3 };
      await smokeRender(new PurchaseConfirmDialog({ actor, change, initialXp: 4, initialNote: "Q note" }, () => {}), assert, "purchase-confirm", {
        titleKey: "EX2E.PurchaseConfirmTitle",
        checks: (el, dlg) => {
          const values = qa(el, ".readonly-value").map(txt);
          assert.ok(values.includes("Q Trait"), "trait label");
          assert.ok(values.includes("2 → 3"), "old → new");
          assert.equal(need(assert, el, "input[name='xpCost']", "purchase-confirm").value, "4");
          assert.equal(need(assert, el, "input[name='note']", "purchase-confirm").value, "Q note");
          need(assert, el, ".purchase-stub-hint", "purchase-confirm");
          const available = Number(actor.system.experience?.value ?? 0);
          const warn = need(assert, el, ".purchase-overdraft", "purchase-confirm");
          assert.equal(warn.hidden, !(4 > available), "overdraft visibility follows entered > available");
          assert.equal(txt(warn), game.i18n.format("EX2E.PurchaseConfirmOverdraft", { available }));
          actionButton(assert, el, dlg, "confirmPurchase", "purchase-confirm");
          assert.equal(!!q(el, "button[data-action='bypassPurchase']"), game.user.isGM, "bypass button only for GM");
        }
      });
    });

    // ── Bucket B: real actor / stub item ────────────────────────────────────
    // Fails if: the window title is not EX2E.FlurryTitle, the header drops the actor name, the two
    // primed flurry rows (actionKey select + speed/dvMod inputs) are missing, the remove buttons are
    // not disabled at the 2-action minimum, or the preview/addAction/confirm/cancel/removeAction
    // landmarks are missing or unregistered; or close() leaves the dialog registered.
    it("[UI-DIALOGS-10] flurry-declaration renders", async () => {
      const actor = await createTempCharacter({ name: "Q-DLG-flurry" });
      await smokeRender(new FlurryDeclarationDialog({ actor, actorName: actor.name }, () => {}), assert, "flurry-declaration", {
        titleKey: "EX2E.FlurryTitle",
        checks: (el, dlg) => {
          assert.equal(txt(q(el, ".flurry-header strong")), "Q-DLG-flurry");
          assert.equal(qa(el, ".flurry-row[data-index]").length, 2, "two primed rows");
          for (const i of [0, 1]) {
            need(assert, el, `select[name='actions.${i}.actionKey']`, "flurry-declaration");
            need(assert, el, `input[name='actions.${i}.speed']`, "flurry-declaration");
            need(assert, el, `input[name='actions.${i}.dvMod']`, "flurry-declaration");
          }
          const removes = qa(el, "button[data-action='removeAction']");
          assert.equal(removes.length, 2);
          assert.ok(removes.every(b => b.disabled), "remove disabled at the 2-action minimum");
          need(assert, el, "[data-preview='count']", "flurry-declaration");
          for (const a of ["addAction", "removeAction", "confirm", "cancel"]) actionButton(assert, el, dlg, a, "flurry-declaration");
        }
      });
    });
    // Fails if: the window title is not EX2E.ShapeshiftDialogTitle, the targetFormId radios lose the
    // always-present Human shape option (value "", checked, localized EX2E.HumanShape, "(1m)") or the
    // confirmShapeshift button is missing or unregistered; or close() leaves the dialog registered.
    it("[UI-DIALOGS-11] shapeshift renders", async () => {
      const actor = await createTempCharacter({ name: "Q-DLG-shapeshift" });
      await smokeRender(new ShapeshiftDialog({ actor }, () => {}), assert, "shapeshift", {
        titleKey: "EX2E.ShapeshiftDialogTitle",
        checks: (el, dlg) => {
          const radios = qa(el, "input[type='radio'][name='targetFormId']");
          assert.ok(radios.length >= 1, "at least the Human shape option");
          assert.equal(radios[0].value, "");
          assert.equal(radios[0].checked, true, "Human shape preselected");
          const label = radios[0].closest("label");
          assert.equal(txt(q(label, ".form-name")), game.i18n.localize("EX2E.HumanShape"));
          assert.equal(txt(q(label, ".form-cost")), "(1m)");
          actionButton(assert, el, dlg, "confirmShapeshift", "shapeshift");
        }
      });
    });
    // Fails if: the window title is not EX2E.CooperativeActivationTitle, the charm name or mote cost
    // note is missing, an eligible candidate lacks an enabled .supporter-check[data-actor-id], an
    // ineligible one is not disabled with its localized reason, or the cooperate/solo buttons are
    // missing or unregistered; or close() leaves the dialog registered.
    it("[UI-DIALOGS-12] cooperative-charm renders", async () => {
      const okActor  = await createTempCharacter({ name: "Q-DLG-coop-ok" });
      const badActor = await createTempCharacter({ name: "Q-DLG-coop-bad" });
      const charm = { name: "Q Coop Charm", system: { cost: { motes: 0 } } };
      const candidates = [
        { actor: okActor,  eligible: true,  reason: null },
        { actor: badActor, eligible: false, reason: "EX2E.CooperationIneligibleNotDB" }
      ];
      await smokeRender(new CooperativeCharmDialog(charm, candidates, {}, () => {}), assert, "cooperative-charm", {
        titleKey: "EX2E.CooperativeActivationTitle",
        checks: (el, dlg) => {
          assert.equal(txt(q(el, ".charm-name-label strong")), "Q Coop Charm");
          assert.ok(txt(q(el, ".mote-cost-note")).includes("0m"), "mote cost note");
          const ok  = need(assert, el, `.supporter-check[data-actor-id="${okActor.id}"]`, "cooperative-charm");
          const bad = need(assert, el, `.supporter-check[data-actor-id="${badActor.id}"]`, "cooperative-charm");
          assert.equal(ok.disabled, false);
          assert.equal(bad.disabled, true);
          assert.equal(txt(q(bad.closest("li"), ".candidate-reason")), game.i18n.localize("EX2E.CooperationIneligibleNotDB"));
          assert.equal(txt(q(ok.closest("li"), ".candidate-name")), "Q-DLG-coop-ok");
          for (const a of ["cooperate", "solo"]) actionButton(assert, el, dlg, a, "cooperative-charm");
        }
      });
    });

    // ── Bucket C: target/combat stub ────────────────────────────────────────
    // Fails if: the window title (the class's title getter) is not EX2E.CountermagicTitle, the spell
    // name from the effect flag is not shown, the tradition/circle line is not the localized
    // Sorcery · Terrestrial default, the hidden motes/charmIndex inputs lose their defaults (10 / 0),
    // or the confirm/cancel buttons are missing or unregistered; or close() leaves it registered.
    it("[UI-DIALOGS-13] countermagic renders", async () => {
      const counterActor = await createTempCharacter({ name: "Q-DLG-counter" });
      const target = { type: "effect-self", ae: { flags: { exalted2e: { spellEffect: { spellName: "Q Spell" } } }, name: "x" } };
      await smokeRender(new CountermagicDialog({ target, counterActor, eligibleCharms: [] }, () => {}), assert, "countermagic", {
        titleKey: "EX2E.CountermagicTitle",
        checks: (el, dlg) => {
          assert.equal(txt(q(el, ".spell-info strong")), "Q Spell");
          assert.equal(txt(q(el, ".tradition-circle")),
            `${game.i18n.localize("EX2E.TraditionSorcery")} · ${game.i18n.localize("EX2E.CircleTerrestrial")}`);
          assert.equal(need(assert, el, "input[name='motes']", "countermagic").value, "10");
          assert.equal(need(assert, el, "input[name='charmIndex']", "countermagic").value, "0");
          need(assert, el, ".pool-info", "countermagic");
          for (const a of ["confirm", "cancel"]) actionButton(assert, el, dlg, a, "countermagic");
        }
      });
    });

    // ── Bucket D: config dialogs (default ctor, no resolve) ──────────────────
    // Fails if: the window title is not EX2E.PermissionsConfigTitle, any PERMISSION_KEY_ORDER key
    // lacks its <select name=key> with a role-choice option, or the resetDefaults button / submit
    // button are missing or unregistered; or close() leaves the dialog registered.
    it("[UI-DIALOGS-14] permissions-config renders", async () => {
      await smokeRender(new PermissionsConfigDialog({}), assert, "permissions-config", {
        titleKey: "EX2E.PermissionsConfigTitle",
        checks: (el, dlg) => {
          for (const key of PERMISSION_KEY_ORDER) {
            const sel = need(assert, el, `select[name='${key}']`, "permissions-config");
            assert.ok(sel.options.length >= 1, `role choices for ${key}`);
          }
          assert.equal(qa(el, "select[name]").length, PERMISSION_KEY_ORDER.length, "one select per permission key");
          actionButton(assert, el, dlg, "resetDefaults", "permissions-config");
          need(assert, el, "button[type='submit']", "permissions-config");
        }
      });
    });
    // Fails if: the window title is not EX2E.XpCostsConfigTitle, a general.<key> input is missing or
    // its placeholder is not the XP_COST_DEFAULTS value, the per-exalt <details> sections or total
    // input count differ from XP_COST_EXALT_ORDER/XP_COST_DEFAULTS, or the resetDefaults/submit
    // buttons are missing or unregistered; or close() leaves the dialog registered.
    it("[UI-DIALOGS-15] xp-costs-config renders", async () => {
      await smokeRender(new XpCostsConfigDialog({}), assert, "xp-costs-config", {
        titleKey: "EX2E.XpCostsConfigTitle",
        checks: (el, dlg) => {
          for (const [k, def] of Object.entries(XP_COST_DEFAULTS.general)) {
            const input = need(assert, el, `input[name='general.${k}']`, "xp-costs-config");
            assert.equal(input.placeholder, String(def), `placeholder for general.${k}`);
          }
          assert.equal(qa(el, "details.xp-costs-exalt").length, XP_COST_EXALT_ORDER.length, "one section per exalt type");
          const expected = Object.keys(XP_COST_DEFAULTS.general).length
            + XP_COST_EXALT_ORDER.reduce((n, t) => n + Object.keys(XP_COST_DEFAULTS[t]).length, 0);
          assert.equal(qa(el, "input[type='number']").length, expected, "total cost input count");
          actionButton(assert, el, dlg, "resetDefaults", "xp-costs-config");
          need(assert, el, "button[type='submit']", "xp-costs-config");
        }
      });
    });

    // ── Bucket E: real actor + system globals (present at runtime) ───────────
    // Fails if: the window title is not EX2E.AnimaColorDialogTitle, the three tier rows or their
    // selects (tokenmagic presets when that module is active, glow/light selects otherwise) are
    // missing, the slot circles / palette swatches (getAnimaPalette) are wrong when tokenmagic is off,
    // or the confirm/cancel buttons are missing or unregistered; or close() leaves it registered.
    it("[UI-DIALOGS-16] anima-color renders", async () => {
      const actor = await createTempCharacter({ name: "Q-DLG-anima" });
      await smokeRender(new AnimaColorDialog({ actor }), assert, "anima-color", {
        titleKey: "EX2E.AnimaColorDialogTitle",
        checks: (el, dlg) => {
          assert.equal(qa(el, ".acd-effect-row").length, 3, "burning/bonfire/totemic rows");
          if (game.modules.get("tokenmagic")?.active === true) {
            assert.equal(qa(el, "select.acd-tmfx-select").length, 3);
            assert.equal(qa(el, "button[data-action='editTmfxPreset']").length, 3);
            assert.equal(typeof dlg.options.actions.editTmfxPreset, "function");
          } else {
            assert.equal(qa(el, "select.acd-effect-select").length, 3);
            assert.equal(qa(el, "select.acd-light-select").length, 3);
            assert.equal(qa(el, ".acd-slot-circle").length, 3, "three anima slots");
            assert.equal(qa(el, ".acd-swatch[data-action='assignSlot']").length, getAnimaPalette(actor).length, "palette swatches");
            assert.equal(typeof dlg.options.actions.assignSlot, "function");
          }
          for (const a of ["confirm", "cancel"]) actionButton(assert, el, dlg, a, "anima-color");
        }
      });
    });
    // Fails if: the window title is not EX2E.DestinyCreateButton, the destinyType select loses its
    // ascending/descending options, the college select does not list the sidereal colleges,
    // the Prayer Roll button is not disabled while no college is chosen, the create button shows
    // early, or the runPrayerRoll/runEffectRoll/createDestiny actions are unregistered; or close() leaves it registered.
    it("[UI-DIALOGS-17] destiny-creation renders", async () => {
      const actor = await createTempCharacter({ name: "Q-DLG-destiny" });
      const EX = game.exalted2e.EX2E;
      await smokeRender(new DestinyCreationDialog(actor), assert, "destiny-creation", {
        titleKey: "EX2E.DestinyCreateButton",
        checks: (el, dlg) => {
          const types = qa(el, "select[name='destinyType'] option").map(o => o.value);
          assert.deepEqual(types, ["ascending", "descending"]);
          const colleges = qa(el, "select[name='college'] option").map(o => o.value).filter(Boolean);
          const expected = Object.entries(EX.siderealColleges).filter(([, v]) => v.maiden in EX.siderealMaidens).map(([k]) => k);
          assert.deepEqual([...colleges].sort(), [...expected].sort(), "college options");
          assert.equal(actionButton(assert, el, dlg, "runPrayerRoll", "destiny-creation").disabled, true, "no college -> prayer roll disabled");
          for (const a of ["runEffectRoll", "createDestiny"]) {
            assert.equal(typeof dlg.options.actions[a], "function", `action ${a} registered`);
          }
          assert.equal(q(el, "button[data-action='createDestiny']"), null, "create button hidden until prayer + effect rolls done");
        }
      });
    });
    // Fails if: the window title is not EX2E.EruptionAllocation, the four category inputs
    // (blight/branding/conduit/stigmata) are missing, the total does not start at "0 / 5", the confirm
    // button is not disabled at 0 points spent, a + click does not raise blight to 1 and the total to
    // "1 / 5", or the confirmAllocation action is unregistered; or close() leaves it registered.
    it("[UI-DIALOGS-18] eruption-allocation renders", async () => {
      const actor = await createTempCharacter({ name: "Q-DLG-eruption" });
      await smokeRender(new EruptionAllocationDialog(actor, 5), assert, "eruption-allocation", {
        titleKey: "EX2E.EruptionAllocation",
        checks: (el, dlg) => {
          const cats = qa(el, ".eruption-cat-input").map(i => i.dataset.category);
          assert.deepEqual(cats, ["blight", "branding", "conduit", "stigmata"]);
          assert.equal(txt(q(el, ".eruption-total-display")), "0 / 5");
          const confirm = actionButton(assert, el, dlg, "confirmAllocation", "eruption-allocation");
          assert.equal(confirm.disabled, true, "confirm disabled until all points are allocated");
          need(assert, el, ".eruption-step-btn[data-category='blight'][data-step='1']", "eruption-allocation").click();
          assert.equal(q(el, ".eruption-cat-input[data-category='blight']").value, "1");
          assert.equal(txt(q(el, ".eruption-total-display")), "1 / 5");
        }
      });
    });
    // Fails if: the window title is not EX2E.SelectVirtueFlaw, the exaltType select does not list every
    // EX2E.splatTypes entry with "solar" selected, the search input is missing, the entry list shows
    // neither rows (selectEntry) nor the localized empty message, the confirmPick button is enabled
    // before a selection, or confirmPick/selectEntry are unregistered; or close() leaves it registered.
    it("[UI-DIALOGS-19] virtueflaw-picker renders", async () => {
      const EX = game.exalted2e.EX2E;
      await smokeRender(new VirtueFlawPickerDialog({ exaltType: "solar" }, () => {}), assert, "virtueflaw-picker", {
        titleKey: "EX2E.SelectVirtueFlaw",
        checks: (el, dlg) => {
          const sel = need(assert, el, "select[name='exaltType']", "virtueflaw-picker");
          assert.equal(sel.options.length, Object.keys(EX.splatTypes).length);
          assert.equal(sel.value, "solar");
          need(assert, el, "input[name='search']", "virtueflaw-picker");
          const rows = qa(el, ".picker-row[data-action='selectEntry']");
          if (rows.length === 0) {
            assert.equal(txt(q(el, ".empty-msg")), game.i18n.localize("EX2E.NoVirtueFlaws"));
          } else {
            assert.ok(rows.every(r => !!r.dataset.uuid), "every row carries its uuid");
          }
          assert.equal(actionButton(assert, el, dlg, "confirmPick", "virtueflaw-picker").disabled, true, "no selection -> confirm disabled");
          assert.equal(typeof dlg.options.actions.selectEntry, "function");
        }
      });
    });
    // Fails if: the window title is not EX2E.MansePowerPickerTitle, the picker body is missing, it
    // shows neither cost groups (with rows) nor the localized empty message, an eligible row's pick
    // button lacks data-power-name, or the pickPower action is unregistered; or close() leaves it
    // registered. (Pack contents depend on the compendium module, so both branches are accepted.)
    it("[UI-DIALOGS-20] manse-power-picker renders", async () => {
      await smokeRender(new MansePowerPickerDialog({ rating: 3, manseAspect: "", existingNames: [] }, () => {}), assert, "manse-power-picker", {
        titleKey: "EX2E.MansePowerPickerTitle",
        checks: (el, dlg) => {
          need(assert, el, ".manse-power-picker-body", "manse-power-picker");
          const groups = qa(el, "details.mpp-group");
          if (groups.length === 0) {
            assert.equal(txt(q(el, ".mpp-empty")), game.i18n.localize("EX2E.MansePowerPickerEmpty"));
          } else {
            assert.ok(groups.every(g => g.querySelector(".mpp-row")), "every group has rows");
            for (const b of qa(el, "button.mpp-pick")) assert.ok(b.dataset.powerName, "pick button carries power name");
          }
          assert.equal(typeof dlg.options.actions.pickPower, "function");
        }
      });
    });
  });
}
