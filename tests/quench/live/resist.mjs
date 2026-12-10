// tests/quench/live/resist.mjs
// Ephemeral resist prompts: the status resist card and the hazard resistance card.
// Real entry points: the exalted2e.attackSuccess hook (statusApply charms), and the hazard behavior's
// TOKEN_ENTER handler (called with a model stand-in, as Foundry calls it with the system model as `this`).
import { assertTestWorld }       from "../_helpers/world.mjs";
import { sweep }                 from "../_helpers/cleanup.mjs";
import { createTempCharacter }   from "../_helpers/actors.mjs";
import { createTempCharm }       from "../_helpers/charms.mjs";
import { stubRollSuccesses }     from "../_helpers/rolls.mjs";
import { waitFor }               from "../_helpers/wait.mjs";

const live = () => game.exalted2e.live;
const closeLog = () => foundry.applications.instances.get("ex2e-live-log")?.close();
const logEntries = type => live().log.entries().filter(e => e.type === type);
const messageIds = () => new Set(game.messages.contents.map(m => m.id));
const newMessages = before => game.messages.contents.filter(m => !before.has(m.id));
const promptButton = choice => document.querySelector(`.ex2e-live-prompt [data-choice='${choice}']`);

async function withSetting(value, fn) {
  const prev = game.settings.get("exalted2e", "ephemeralUi");
  await game.settings.set("exalted2e", "ephemeralUi", value);
  try { return await fn(); }
  finally {
    await closeLog();
    await game.settings.set("exalted2e", "ephemeralUi", prev);
  }
}

/** The real hit path: an attack that landed with a statusApply charm fires the attackSuccess hook. */
async function fireStatusHit(name, { status }) {
  const attacker = await createTempCharacter({ name: `${name}Atk` });
  const target = await createTempCharacter({ name: `${name}Def`, sta: 2, res: 2, playerOwner: true });
  const charm = await createTempCharm(attacker, {
    name: `${name} Venom`, statusApply: { enabled: true, status, resistPool: "@sta + @resistance", onFail: "applyCrippling" },
  });
  const before = messageIds();
  Hooks.callAll("exalted2e.attackSuccess", {
    attackerActorId: attacker.id,
    attack: { actorId: attacker.id, targetId: target.id, attackCharms: [charm.name] },
  });
  return { attacker, target, charm, before };
}

/** The real hazard path: the behavior's TOKEN_ENTER handler, run by the active GM for a player-owned actor. */
async function enterHazard(actor, { difficulty = 3, hazardName = "Quench Lava" } = {}) {
  const { HazardDamageBehaviorType } = await import("../../../module/data/region-behaviors/hazard-damage.mjs");
  const model = {
    damageOnEntry: true, isSupernatural: false, damagePool: "4", traumaType: "lethal", resistDifficulty: difficulty,
    parent: { id: "behQuench", parent: { id: "regQuench", name: hazardName } },
  };
  const handler = HazardDamageBehaviorType.events[CONST.REGION_EVENTS.TOKEN_ENTER];
  const before = messageIds();
  await handler.call(model, { data: { token: { actor } } });
  return { before };
}

async function withRollStub(successes, fn) {
  const { ExaltedRoll } = await import("../../../module/rolls/exalted-roll.mjs");
  const orig = ExaltedRoll.rollAttributeAbility;
  ExaltedRoll.rollAttributeAbility = async () => ({ successes });
  try { return await fn(); }
  finally { ExaltedRoll.rollAttributeAbility = orig; }
}

export function registerLiveResist(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Live resist prompts", () => {
    before(assertTestWorld);
    afterEach(async () => {
      live().resetForTests?.();
      await closeLog();
      await waitFor(() => document.querySelectorAll(".ex2e-live-prompt").length === 0).catch(() => {});
      await sweep();
    });

    // Fails if: with the setting on the status resist still posts a card, or no Roll/Skip prompt appears.
    it("[LIVE-RESIST-01] setting on: a statusApply hit opens a Roll/Skip prompt and posts no resist card", async function () {
      await withSetting(true, async () => {
        const { before } = await fireStatusHit("LiveR1", { status: "Poison" });
        await waitFor(() => !!promptButton("roll"));
        assert.ok(promptButton("skip"), "Skip is offered");
        assert.equal(newMessages(before).filter(m => m.content.includes("status-resist-card")).length, 0, "no resist card");
        assert.equal(logEntries("status.resist").length, 1, "the prompt is logged");
      });
    });

    // Fails if: Roll does not run the shared resist (no result toast, no status on a failed roll).
    it("[LIVE-RESIST-02] Roll with no successes applies the status and logs the result", async function () {
      await withSetting(true, async () => {
        stubRollSuccesses([], { fallback: 0 });
        const { target } = await fireStatusHit("LiveR2", { status: "Q-LiveR2-Poison" });
        await waitFor(() => !!promptButton("roll"));
        promptButton("roll").click();
        await waitFor(() => target.effects.some(e => e.flags?.exalted2e?.charmStatus === "Q-LiveR2-Poison"));
        await waitFor(() => logEntries("status.resistResult").length === 1);
        assert.equal(logEntries("status.resistResult")[0].title,
          game.i18n.format("EX2E.LiveStatusNotResisted", { target: target.name, status: "Q-LiveR2-Poison" }));
        await waitFor(() => live().flows.size === 0);
      });
    });

    // Fails if: a successful resist still applies the status.
    it("[LIVE-RESIST-03] Roll with a success resists: no status is applied", async function () {
      await withSetting(true, async () => {
        stubRollSuccesses([], { fallback: 2 });
        const { target } = await fireStatusHit("LiveR3", { status: "Q-LiveR3-Poison" });
        await waitFor(() => !!promptButton("roll"));
        promptButton("roll").click();
        await waitFor(() => logEntries("status.resistResult").length === 1);
        assert.isFalse(target.effects.some(e => e.flags?.exalted2e?.charmStatus === "Q-LiveR3-Poison"), "status not applied");
        assert.equal(logEntries("status.resistResult")[0].title,
          game.i18n.format("EX2E.LiveStatusResisted", { target: target.name, status: "Q-LiveR3-Poison" }));
      });
    });

    // Fails if: Skip rolls or applies anything, or leaves the flow open.
    it("[LIVE-RESIST-04] Skip rolls nothing, applies nothing and ends the flow with a notice", async function () {
      await withSetting(true, async () => {
        const stub = stubRollSuccesses([], { fallback: 0 });
        const { target } = await fireStatusHit("LiveR4", { status: "Q-LiveR4-Poison" });
        await waitFor(() => !!promptButton("skip"));
        promptButton("skip").click();
        await waitFor(() => logEntries("resist.notice").length === 1);
        assert.equal(stub.calls.length, 0, "no dice rolled");
        assert.isFalse(target.effects.some(e => e.flags?.exalted2e?.charmStatus === "Q-LiveR4-Poison"));
        await waitFor(() => live().flows.size === 0);
      });
    });

    // Fails if: with the setting off the old card is no longer posted.
    it("[LIVE-RESIST-05] setting off: the status resist card is posted and no prompt opens", async function () {
      await withSetting(false, async () => {
        const { before } = await fireStatusHit("LiveR5", { status: "Poison" });
        await waitFor(() => newMessages(before).some(m => m.content.includes("status-resist-card")));
        assert.notOk(promptButton("roll"), "no prompt");
        assert.equal(logEntries("status.resist").length, 0, "nothing logged");
      });
    });

    // Fails if: the hazard still posts its card with the setting on, or Roll does not reach the resisted notice.
    it("[LIVE-RESIST-06] hazard, setting on: Roll at the difficulty logs the resisted notice, no card, no damage", async function () {
      await withSetting(true, async () => {
        const actor = await createTempCharacter({ name: "LiveR6Hazard", playerOwner: true });
        await withRollStub(5, async () => {
          const { before } = await enterHazard(actor);
          await waitFor(() => !!promptButton("roll"));
          assert.equal(newMessages(before).filter(m => m.content.includes("ex2e-hazard-resistance-card")).length, 0, "no hazard card");
          assert.equal(logEntries("hazard.resist").length, 1, "the prompt is logged");
          promptButton("roll").click();
          await waitFor(() => logEntries("notice.hazardResisted").length === 1);
          const { bashing, lethal, aggravated } = actor.system.health;
          assert.equal(bashing + lethal + aggravated, 0, "no damage");
        });
      });
    });

    // Fails if: a failed hazard resist does not roll and apply the damage through the shared step.
    it("[LIVE-RESIST-07] hazard, setting on: Roll below the difficulty applies the damage and logs it", async function () {
      await withSetting(true, async () => {
        const actor = await createTempCharacter({ name: "LiveR7Hazard", playerOwner: true });
        stubRollSuccesses([], { fallback: 3 });   // the damage roll
        await withRollStub(0, async () => {
          await enterHazard(actor);
          await waitFor(() => !!promptButton("roll"));
          promptButton("roll").click();
          await waitFor(() => logEntries("notice.hazardDamage").length === 1);
          const { bashing, lethal, aggravated } = actor.system.health;
          assert.isAbove(bashing + lethal + aggravated, 0, "damage applied");
        });
      });
    });

    // Fails if: Skip rolls or damages, or leaves the flow open.
    it("[LIVE-RESIST-08] hazard, setting on: Skip does nothing and ends the flow", async function () {
      await withSetting(true, async () => {
        const actor = await createTempCharacter({ name: "LiveR8Hazard", playerOwner: true });
        await withRollStub(0, async () => {
          await enterHazard(actor);
          await waitFor(() => !!promptButton("skip"));
          promptButton("skip").click();
          await waitFor(() => logEntries("resist.notice").length === 1);
          const { bashing, lethal, aggravated } = actor.system.health;
          assert.equal(bashing + lethal + aggravated, 0, "no damage");
          await waitFor(() => live().flows.size === 0);
        });
      });
    });

    // Fails if: with the setting off the hazard card is no longer posted.
    it("[LIVE-RESIST-09] hazard, setting off: the resistance card is posted and no prompt opens", async function () {
      await withSetting(false, async () => {
        const actor = await createTempCharacter({ name: "LiveR9Hazard", playerOwner: true });
        const { before } = await enterHazard(actor);
        await waitFor(() => newMessages(before).some(m => m.content.includes("ex2e-hazard-resistance-card")));
        assert.notOk(promptButton("roll"), "no prompt");
        assert.equal(logEntries("hazard.resist").length, 0, "nothing logged");
      });
    });
  });
}
