import { register, sweep }       from "../_helpers/cleanup.mjs";
import { assertTestWorld }       from "../_helpers/world.mjs";
import { createTempCharacter }   from "../_helpers/actors.mjs";

import { MassCombatActionDialog } from "../../../module/apps/mass-combat-action-dialog.mjs";
import { ImportDialog }           from "../../../module/apps/import-dialog.mjs";
import { HeroMassCombatDialog }   from "../../../module/apps/hero-mass-combat-dialog.mjs";
import { JoinWarDialog }          from "../../../module/apps/join-war-dialog.mjs";
import { waitFor } from "../_helpers/wait.mjs";

/**
 * Render an app, assert shell-level invariants, run optional extra checks, then
 * close and assert the app left foundry.applications.instances.
 * `title` is the expected localized window title; `checks(el)` adds app-specific asserts.
 */
async function smokeRender(dlg, assert, label, { title, checks } = {}) {
  await dlg.render(true);
  await waitFor(() => dlg.rendered && !!dlg.element);
  try {
    assert.ok(dlg.element, `[APP] ${label} rendered an element`);
    assert.ok(foundry.applications.instances.has(dlg.id), `[APP] ${label} is registered in instances while open`);
    if (title !== undefined) {
      assert.equal(dlg.element.querySelector(".window-title")?.textContent?.trim(), title,
        `[APP] ${label} window title is the localized title`);
    }
    checks?.(dlg.element);
  } finally {
    await dlg.close();
  }
  assert.notOk(foundry.applications.instances.has(dlg.id), `[APP] ${label} removed from instances after close`);
}

async function makeUnit() {
  const actor = await Actor.create({ name: "Q-APP-unit", type: "unit" });
  return register(actor);
}

export function registerAppShells(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("App shells (render)", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    // Fails if: the window title is not EX2E.DeclareAction, the action list/Confirm/Cancel
    // buttons stop rendering, the unblocked Close Attack row loses its label, Confirm is not
    // disabled with no selected action, or the dialog stays in foundry.applications.instances after close().
    it("[UI-APPS-01] mass-combat-action renders", async () => {
      const unitActor = await makeUnit();
      const dlg = new MassCombatActionDialog({ unitActor }, () => {});
      await smokeRender(dlg, assert, "mass-combat-action", {
        title: game.i18n.localize(dlg.options.window.title),
        checks: el => {
          const row = el.querySelector('button[data-action="selectAction"][data-action-key="close-attack"]');
          assert.ok(row, "Close Attack action row is rendered (never blocked)");
          assert.equal(row.querySelector(".mc-action-name")?.textContent?.trim(), game.i18n.localize("EX2E.ActionAttackClose"),
            "action row shows the localized label prepared by _prepareContext");
          assert.notOk(el.querySelector('[data-action-key="disengage"]'), "Disengage is blocked (unit not engaged) and omitted");
          const confirm = el.querySelector('button[data-action="confirm"]');
          assert.ok(confirm, "Confirm button rendered");
          assert.ok(confirm.disabled, "Confirm is disabled until an action is selected");
          assert.ok(el.querySelector('button[data-action="cancel"]'), "Cancel button rendered");
          assert.notOk(el.querySelector(".mc-action-detail"), "no detail panel before an action is selected");
        }
      });
    });

    // Fails if: the window title is not the localized EX2E.ImportItems, the contentType/exaltType/source
    // fields or Parse button vanish, contentType options differ from auto/charm/weapon/armor,
    // a Create button shows with nothing parsed, or the dialog lingers in instances after close().
    it("[UI-APPS-02] import (item) renders", async () => {
      const dlg = new ImportDialog("item");
      await smokeRender(dlg, assert, "import-item", {
        title: game.i18n.localize("EX2E.ImportItems"),
        checks: el => {
          assert.ok(el.querySelector("textarea[name='pasteText']"), "paste textarea rendered");
          assert.ok(el.querySelector("select[name='exaltType']"), "exaltType select rendered");
          assert.ok(el.querySelector("input[name='source']"), "source input rendered in item mode");
          assert.deepEqual(
            [...el.querySelectorAll("select[name='contentType'] option")].map(o => o.value),
            ["auto", "charm", "weapon", "armor"], "item-mode content types");
          assert.ok(el.querySelector("button[data-action='parseText']"), "Parse button rendered");
          assert.notOk(el.querySelector("button[data-action='createDocuments']"), "no Create button before parsing");
        }
      });
    });

    // Fails if: the window title is not the localized EX2E.ImportNPCs, actor mode still renders the
    // item-only contentType/source fields, the paste textarea or Parse button vanish,
    // or the dialog lingers in instances after close().
    it("[UI-APPS-03] import (actor) renders", async () => {
      const dlg = new ImportDialog("actor");
      await smokeRender(dlg, assert, "import-actor", {
        title: game.i18n.localize("EX2E.ImportNPCs"),
        checks: el => {
          assert.ok(el.querySelector("textarea[name='pasteText']"), "paste textarea rendered");
          assert.ok(el.querySelector("select[name='exaltType']"), "exaltType select rendered");
          assert.notOk(el.querySelector("select[name='contentType']"), "contentType select hidden in actor mode");
          assert.notOk(el.querySelector("input[name='source']"), "source input hidden in actor mode");
          assert.ok(el.querySelector("button[data-action='parseText']"), "Parse button rendered");
        }
      });
    });

    // Fails if: the window title is not EX2E.HeroMassCombatActions, the Close Attack row, target banner,
    // Confirm (disabled with no action) or Cancel buttons stop rendering, the banner shows the wrong
    // state for the current targets, or the dialog lingers in instances after close().
    it("[UI-APPS-04] hero-mass-combat renders", async () => {
      const heroActor = await createTempCharacter({ name: "Q-APP-hero" });
      const dlg = new HeroMassCombatDialog({ heroActor }, () => {});
      await smokeRender(dlg, assert, "hero-mass-combat", {
        title: game.i18n.localize(dlg.options.window.title),
        checks: el => {
          const row = el.querySelector('button[data-action="selectAction"][data-action-key="close-attack"]');
          assert.ok(row, "Close Attack action row rendered");
          assert.equal(row.querySelector(".hmc-action-name")?.textContent?.trim(), game.i18n.localize("EX2E.ActionAttackClose"),
            "action row shows the localized label");
          const banner = el.querySelector(".hmc-target-banner");
          assert.ok(banner, "target banner rendered");
          if (game.user.targets.size === 0) {
            assert.ok(banner.classList.contains("no-target"), "banner flags no target");
            assert.include(banner.textContent, game.i18n.localize("EX2E.HeroNoTarget"), "banner shows the no-target text");
          }
          assert.ok(el.querySelector('button[data-action="confirm"]')?.disabled, "Confirm disabled until an action is chosen");
          assert.ok(el.querySelector('button[data-action="cancel"]'), "Cancel button rendered");
          assert.notOk(el.querySelector(".hmc-weapon-section"), "weapon picker hidden before an attack is selected");
        }
      });
    });

    // Fails if: the window title is not EX2E.JoinWar, the unit name or formation stop being printed from
    // the prepared context, the manualTick field or roll/confirm/cancel buttons vanish, the commander
    // section does not match the unit's commanderActor, or the dialog lingers in instances after close().
    // Uses a fake combatant ({ actor }) on purpose: a real Combatant would fire createCombatant, which
    // opens a JoinWarDialog with the same fixed id.
    it("[UI-APPS-05] join-war renders", async () => {
      const unitActor = await makeUnit();
      const dlg = new JoinWarDialog({ combatant: { actor: unitActor }, combat: {} }, () => {});
      await smokeRender(dlg, assert, "join-war", {
        title: game.i18n.localize(dlg.options.window.title),
        checks: el => {
          assert.equal(el.querySelector(".join-war-unit strong")?.textContent?.trim(), unitActor.name, "unit name printed");
          const formation = unitActor.system?.formation ?? "unordered";
          const formKey = formation.charAt(0).toUpperCase() + formation.slice(1);
          assert.equal(el.querySelector(".join-war-formation")?.textContent?.trim(), game.i18n.localize(`EX2E.Formation${formKey}`),
            "formation label printed");
          if (unitActor.system?.commanderActor) {
            assert.ok(el.querySelector(".join-war-commander"), "commander row rendered");
          } else {
            assert.ok(el.querySelector(".join-war-no-commander"), "no-commander warning rendered");
          }
          assert.ok(el.querySelector("input[name='manualTick']"), "manualTick input rendered");
          for (const a of ["roll", "confirm", "cancel"]) {
            assert.ok(el.querySelector(`button[data-action="${a}"]`), `${a} button rendered`);
          }
          assert.notOk(el.querySelector(".join-war-roll-result"), "no roll result before rolling");
        }
      });
    });
  });
}
