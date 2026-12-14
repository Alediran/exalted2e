import { assertTestWorld } from "../_helpers/world.mjs";
import { sweep }           from "../_helpers/cleanup.mjs";
import { waitFor, deleteNewMessages } from "../_helpers/wait.mjs";
import { ex2eConfirm, ex2ePick } from "../../../module/apps/ex2e-dialog.mjs";
import { GmRollPoolDialog }      from "../../../module/dialogs/gm-roll-pool-dialog.mjs";
import { Step2DefenseDialog }    from "../../../module/dialogs/step2-defense-dialog.mjs";
import { CounterattackDialog }   from "../../../module/dialogs/counterattack-dialog.mjs";
import { RollDialog }            from "../../../module/rolls/roll-dialog.mjs";
import { AttackDialog }          from "../../../module/rolls/attack-dialog.mjs";
import { SocialAttackDialog }    from "../../../module/dialogs/social-attack-dialog.mjs";
import { createTempCharacter }   from "../_helpers/actors.mjs";
import { PurchaseConfirmDialog }      from "../../../module/dialogs/purchase-confirm-dialog.mjs";
import { PermissionsConfigDialog }    from "../../../module/dialogs/permissions-config-dialog.mjs";

const $$ = sel => [...document.querySelectorAll(sel)];
const live = () => game.exalted2e.live;

async function withSetting(value, fn) {
  const prev = game.settings.get("exalted2e", "ephemeralUi");
  await game.settings.set("exalted2e", "ephemeralUi", value);
  try { return await fn(); }
  finally { await game.settings.set("exalted2e", "ephemeralUi", prev); }
}

/** Wait for a DialogV2 button by action and return it. */
const dialogButton = action => waitFor(() => document.querySelector(`.application button[data-action='${action}']`));

/** Assert the window shell is a plain app frame (not a native <dialog>) with a kit footer; returns the confirm and cancel buttons. */
function assertKitShell(assert, root, label, confirmAction, cancelAction = null) {
  assert.notEqual(root.tagName, "DIALOG", `${label}: window is not a <dialog>`);
  assert.ok(root.querySelector(".ex2e-footer"), `${label}: has .ex2e-footer`);
  const confirm = root.querySelector(`.ex2e-footer button[data-action='${confirmAction}']`);
  assert.ok(confirm, `${label}: confirm button ${confirmAction}`);
  assert.ok(confirm.classList.contains("ex2e-btn") && confirm.classList.contains("ex2e-btn--primary"), `${label}: confirm is ex2e-btn--primary`);
  const cancel = cancelAction ? root.querySelector(`.ex2e-footer button[data-action='${cancelAction}']`) : null;
  if (cancelAction) assert.ok(cancel, `${label}: cancel button ${cancelAction}`);
  return { confirm, cancel };
}

/** Mount a kit button inside .exalted2e; returns { btn, remove }. */
function mountButton(cls) {
  const wrap = document.createElement("div");
  wrap.className = "exalted2e";
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = cls;
  btn.textContent = "Q";
  wrap.appendChild(btn);
  document.body.appendChild(wrap);
  return { btn, remove: () => wrap.remove() };
}

export function registerUiKit(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("UI shared kit", () => {
    before(() => assertTestWorld());
    afterEach(async () => {
      live().resetForTests?.();
      foundry.applications.instances.get("ex2e-gm-roll-pool-dialog")?.close();
      for (const id of ["ex2e-step2-defense-dialog", "ex2e-counterattack-dialog", "ex2e-roll-dialog", "ex2e-attack-dialog", "ex2e-social-attack-dialog", "ex2e-purchase-confirm", "ex2e-permissions-config"]) {
        foundry.applications.instances.get(id)?.close();
      }
      await sweep();
    });

    // Fails if: ex2eConfirm drops the button callback values (Yes must be true, No false).
    it("[UI-KIT-01] ex2eConfirm resolves true on Yes and false on No", async () => {
      const yes = ex2eConfirm({ title: "Q confirm yes", body: "<p>Q</p>" });
      (await dialogButton("yes")).click();
      assert.strictEqual(await yes, true);
      await waitFor(() => !document.querySelector(".application button[data-action='yes']"));
      const no = ex2eConfirm({ title: "Q confirm no", body: "<p>Q</p>" });
      (await dialogButton("no")).click();
      assert.strictEqual(await no, false);
      await waitFor(() => !document.querySelector(".application button[data-action='no']"));
    });

    // Fails if: ex2ePick single stops resolving the clicked id, multi stops resolving checked ids,
    // or closing the dialog stops resolving null.
    it("[UI-KIT-02] ex2ePick resolves the choice, the checked ids, or null on close", async () => {
      const single = ex2ePick({ title: "Q pick", choices: [{ id: "a", label: "Alpha" }, { id: "b", label: "Beta" }] });
      (await dialogButton("b")).click();
      assert.strictEqual(await single, "b");
      await waitFor(() => !document.querySelector(".application button[data-action='b']"));

      const multi = ex2ePick({ title: "Q multi", multi: true, choices: ["x", "y", "z"] });
      await dialogButton("ok");
      const boxes = $$(".application input[name='pick']");
      assert.equal(boxes.length, 3);
      boxes[0].checked = true;
      boxes[2].checked = true;
      document.querySelector(".application button[data-action='ok']").click();
      assert.deepEqual(await multi, ["x", "z"]);
      await waitFor(() => !document.querySelector(".application button[data-action='ok']"));

      const closing = ex2ePick({ title: "Q close", choices: ["a", "b"] });
      await dialogButton("a");
      const app = [...foundry.applications.instances.values()].find(a => a.element?.querySelector("button[data-action='a']"));
      assert.ok(app, "found the pick dialog");
      await app.close();
      assert.strictEqual(await closing, null);
    });

    // Fails if: the kit button loses to the _base.css reset (transparent background or no border).
    it("[UI-KIT-03] kit button computed style beats the base reset", () => {
      const { btn, remove } = mountButton("ex2e-btn ex2e-btn--primary");
      try {
        const cs = getComputedStyle(btn);
        assert.notEqual(cs.backgroundColor, "rgba(0, 0, 0, 0)", "primary has a background");
        assert.equal(cs.borderTopWidth, "1px");
      } finally { remove(); }
    });

    // Fails if: the danger variant renders the same border color as the plain button.
    it("[UI-KIT-04] ex2e-btn--danger border differs from plain", () => {
      const plain = mountButton("ex2e-btn");
      const danger = mountButton("ex2e-btn ex2e-btn--danger");
      try {
        assert.notEqual(getComputedStyle(danger.btn).borderTopColor, getComputedStyle(plain.btn).borderTopColor);
      } finally { plain.remove(); danger.remove(); }
    });

    // Fails if: the live prompt choice buttons lose the ex2e-btn class or the first loses the primary variant.
    it("[UI-KIT-05] live prompt buttons use the kit classes", async () => {
      await withSetting(true, async () => {
        const pending = live().ask({
          family: "attack", type: "attack.declared", audience: [game.user.id],
          display: { title: "Kit prompt", lines: ["line"] },
          prompt: { header: "H", choices: [{ id: "a", label: "Alpha" }, { id: "b", label: "Beta" }] },
        });
        await waitFor(() => document.querySelector(".ex2e-live-prompt [data-choice='a']"));
        const buttons = $$(".ex2e-live-prompt button[data-choice]");
        assert.equal(buttons.length, 2);
        assert.ok(buttons.every(b => b.classList.contains("ex2e-btn")), "all have ex2e-btn");
        assert.ok(buttons[0].classList.contains("ex2e-btn--primary"), "first is primary");
        assert.notOk(buttons[1].classList.contains("ex2e-btn--primary"), "second is not primary");
        buttons[0].click();
        await pending;
        await waitFor(() => $$(".ex2e-live-prompt").length === 0);
      });
    });

    // Fails if: the GM pool dialog footer loses kit classes, cancel stops resolving null / closing,
    // or confirm with one trait stops posting a gmRollPool chat card (setting off).
    it("[UI-KIT-06] GM roll pool dialog uses the kit and cancels and confirms", async () => {
      await withSetting(false, async () => {
        const cancelled = GmRollPoolDialog.prompt({});
        await waitFor(() => document.querySelector("#ex2e-gm-roll-pool-dialog button[data-action='confirm']"));
        const root = document.querySelector("#ex2e-gm-roll-pool-dialog");
        for (const a of ["confirm", "cancel"]) {
          assert.ok(root.querySelector(`button[data-action='${a}']`).classList.contains("ex2e-btn"), `${a} has ex2e-btn`);
        }
        root.querySelector("button[data-action='cancel']").click();
        assert.strictEqual(await cancelled, null);
        await waitFor(() => !document.querySelector("#ex2e-gm-roll-pool-dialog"));

        const before = new Set(game.messages.map(m => m.id));
        const sizeBefore = game.messages.size;
        const confirmed = GmRollPoolDialog.prompt({});
        await waitFor(() => document.querySelector("#ex2e-gm-roll-pool-dialog input[name='traits']"));
        try {
          document.querySelector("#ex2e-gm-roll-pool-dialog input[name='traits']").checked = true;
          document.querySelector("#ex2e-gm-roll-pool-dialog button[data-action='confirm']").click();
          assert.strictEqual(await confirmed, true);
          await waitFor(() => game.messages.size === sizeBefore + 1);
          const msg = game.messages.find(m => !before.has(m.id));
          assert.ok(msg?.flags?.exalted2e?.gmRollPool, "card carries the gmRollPool flag");
        } finally {
          await deleteNewMessages(before);
        }
      });
    });

    // Fails if: Step2Defense or Counterattack render inside a native <dialog>, lose the kit footer or
    // the primary confirm button, or cancel stops resolving null.
    it("[UI-KIT-07] Step2Defense and Counterattack dialogs use the kit shell and cancel to null", async () => {
      const charms = [{ id: "qk1", name: "Q Kit Charm", system: { cost: { formula: "3m" } } }];
      const step2 = Step2DefenseDialog.prompt({ charms, defenseType: "dodge", dv: 3, targetName: "Q Kit" });
      await waitFor(() => document.querySelector("#ex2e-step2-defense-dialog button[data-action='confirm']"));
      const s2 = assertKitShell(assert, document.querySelector("#ex2e-step2-defense-dialog"), "step2", "confirm", "cancel");
      s2.cancel.click();
      assert.strictEqual(await step2, null);
      await waitFor(() => !document.querySelector("#ex2e-step2-defense-dialog"));

      const weaponModes = [{ weaponId: "qw1", modeIndex: 0, label: "Q Sword (melee)" }];
      const counter = CounterattackDialog.prompt({ charms, weaponModes, targetName: "Q Kit" });
      await waitFor(() => document.querySelector("#ex2e-counterattack-dialog button[data-action='confirm']"));
      const ca = assertKitShell(assert, document.querySelector("#ex2e-counterattack-dialog"), "counterattack", "confirm", "cancel");
      ca.cancel.click();
      assert.strictEqual(await counter, null);
      await waitFor(() => !document.querySelector("#ex2e-counterattack-dialog"));
    });

    // Fails if: Roll, Attack or Social Attack dialogs render in a native <dialog>, lose the kit footer,
    // or their confirm buttons lose the primary variant or their data-action (confirmRoll, confirmAttack,
    // confirmSocialAttack) that other Quench batches click. Each dialog is rendered directly and closed
    // without confirming, so no roll is made.
    it("[UI-KIT-08] Roll, Attack and Social Attack dialogs use the kit footer and keep their confirm actions", async () => {
      const attacker = await createTempCharacter({ name: "Q-KIT-atk", cha: 3, app: 2 });
      const target = await createTempCharacter({ name: "Q-KIT-tgt", wit: 2 });
      const cases = [
        { label: "roll", id: "ex2e-roll-dialog", action: "confirmRoll", dialog: new RollDialog({ pool: 3 }, () => {}) },
        { label: "attack", id: "ex2e-attack-dialog", action: "confirmAttack", dialog: new AttackDialog({ pool: 3 }, () => {}) },
        { label: "social attack", id: "ex2e-social-attack-dialog", action: "confirmSocialAttack",
          dialog: new SocialAttackDialog({ attacker, target, attribute: "charisma", ability: "presence", intent: "build" }, () => {}) },
      ];
      for (const { label, id, action, dialog } of cases) {
        try {
          await dialog.render({ force: true });
          await waitFor(() => dialog.rendered && dialog.element?.querySelector(`button[data-action='${action}']`));
          assert.equal(dialog.element.id, id, `${label}: window id`);
          assertKitShell(assert, dialog.element, label, action);
        } finally {
          await dialog.close();
        }
      }
    });

    // Fails if: PurchaseConfirmDialog loses the kit footer, confirmPurchase stops being the primary button,
    // the GM bypass button loses ex2e-btn, or the overdraft warning stops being a danger note.
    it("[UI-KIT-09] PurchaseConfirmDialog uses the kit footer, buttons and danger note", async () => {
      const actor = await createTempCharacter({ name: "Q-KIT-purchase" });
      const dialog = new PurchaseConfirmDialog({ actor, change: { traitLabel: "Q Trait", oldValue: 2, newValue: 3 }, initialXp: 4 }, () => {});
      try {
        await dialog.render({ force: true });
        await waitFor(() => dialog.rendered && dialog.element?.querySelector("button[data-action='confirmPurchase']"));
        const { confirm } = assertKitShell(assert, dialog.element, "purchase", "confirmPurchase");
        if (game.user.isGM) {
          const bypass = dialog.element.querySelector(".ex2e-footer button[data-action='bypassPurchase']");
          assert.ok(bypass?.classList.contains("ex2e-btn"), "bypass is ex2e-btn");
        }
        assert.ok(confirm.closest("form"), "confirm stays inside the form");
        const warn = dialog.element.querySelector(".purchase-overdraft");
        assert.ok(warn?.classList.contains("ex2e-note") && warn.classList.contains("ex2e-note--danger"), "overdraft warning is an ex2e-note--danger");
      } finally {
        await dialog.close();
      }
    });

    // Fails if: the Permissions settings menu loses the kit footer, its Save submit button stops being
    // primary (or stops being type=submit), or Reset stops being the danger button wired to resetDefaults.
    it("[UI-KIT-10] Permissions config menu uses the kit footer with primary Save and danger Reset", async () => {
      const dialog = new PermissionsConfigDialog({});
      try {
        await dialog.render({ force: true });
        await waitFor(() => dialog.rendered && dialog.element?.querySelector("button[data-action='resetDefaults']"));
        assert.notEqual(dialog.element.tagName, "DIALOG", "window is not a <dialog>");
        const footer = dialog.element.querySelector(".ex2e-footer");
        assert.ok(footer, "has .ex2e-footer");
        const save = footer.querySelector("button[type='submit']");
        assert.ok(save?.classList.contains("ex2e-btn") && save.classList.contains("ex2e-btn--primary"), "Save is ex2e-btn--primary submit");
        const reset = footer.querySelector("button[data-action='resetDefaults']");
        assert.ok(reset?.classList.contains("ex2e-btn") && reset.classList.contains("ex2e-btn--danger"), "Reset is ex2e-btn--danger");
      } finally {
        await dialog.close();
      }
    });
  });
}
