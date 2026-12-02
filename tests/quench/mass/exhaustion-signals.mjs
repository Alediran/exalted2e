import { assertTestWorld } from "../_helpers/world.mjs";
import { rollMassCombatAttack } from "../../../module/rolls/mass-combat-roll.mjs";
import { rollExhaustion, performSignalUnits, rollCharge } from "../../../module/rolls/unit-action-roll.mjs";
import { stubEvaluateSuccesses, newMessagesSince } from "../_helpers/mass-combat.mjs";

export function registerMassCombatPhase6(context) {
  const { describe, it, assert, before, after } = context;

  before(assertTestWorld);

  let commanderActor, unitActor, defenderActor;

  before(async () => {
    commanderActor = await Actor.create({
      name: "P6Commander",
      type: "character",
      system: {
        attributes: { charisma: { value: 5 } },
        abilities:  { war: { value: 5 } }
      }
    });

    unitActor = await Actor.create({
      name: "P6ExhaustUnit",
      type: "unit",
      system: {
        magnitude:        { value: 3, max: 5 },
        drill:            2,
        endurance:        3,
        morale:           2,
        armorFatigue:     0,
        engaged:          false,
        commanderActorId: commanderActor.id,
      }
    });

    defenderActor = await Actor.create({
      name: "P6Defender",
      type: "unit",
      system: {
        magnitude: { value: 3, max: 5 },
        drill:     1,
        endurance: 2,
        morale:    2,
      }
    });
  });

  after(async () => {
    await unitActor?.delete();
    await defenderActor?.delete();
    await commanderActor?.delete();
  });

  describe("rollExhaustion success", () => {
    it("[MASS-EXHAUSTION-01] endurance unchanged on success (pool 10 vs diff 1)", async () => {
      await unitActor.update({ "system.armorFatigue": 0, "system.endurance": 3, "system.engaged": false });
      const fresh = game.actors.get(unitActor.id);
      const result = await rollExhaustion(fresh, { charged: false });
      // Pool and difficulty are deterministic; dice outcome is not.
      assert.equal(result.pool, 10, "pool should be 10 (commander charisma 5 + war 5)");
      assert.equal(result.difficulty, 1, "difficulty should be 1 (armorFatigue=0, morale=2, not engaged)");
      const after = game.actors.get(unitActor.id);
      if (result.success) {
        assert.equal(after.system.endurance, 3, "endurance unchanged on success");
      } else {
        assert.equal(after.system.endurance, 2, "endurance decremented on failure");
        // Restore for subsequent tests
        await unitActor.update({ "system.endurance": 3 });
      }
    });
  });

  describe("rollExhaustion failure", () => {
    it("[MASS-EXHAUSTION-02] endurance decremented on failure (pool=1 vs diff=6)", async () => {
      // Clear commander → pool=Math.max(1,0)=1; armorFatigue=4+engaged=true → diff=6; 1 die can't reach 6 successes
      await unitActor.update({ "system.commanderActorId": "", "system.armorFatigue": 4, "system.engaged": true, "system.endurance": 3 });
      const fresh = game.actors.get(unitActor.id);
      const result = await rollExhaustion(fresh, { charged: false });
      assert.ok(!result.success, "roll should fail (pool=1 vs diff=6)");
      const after = game.actors.get(unitActor.id);
      assert.equal(after.system.endurance, 2, "endurance decremented by 1");
      await unitActor.update({ "system.commanderActorId": commanderActor.id, "system.armorFatigue": 0, "system.engaged": false, "system.endurance": 3 });
    });
  });

  describe("rollExhaustion failure at endurance 1", () => {
    it("[MASS-EXHAUSTION-03] nowFatigued is true when endurance reaches 0", async () => {
      // Same deterministic failure setup: pool=1 vs diff=6
      await unitActor.update({ "system.commanderActorId": "", "system.armorFatigue": 4, "system.engaged": true, "system.endurance": 1 });
      const fresh = game.actors.get(unitActor.id);
      const result = await rollExhaustion(fresh, { charged: false });
      assert.ok(!result.success, "roll failed");
      assert.ok(result.nowFatigued, "nowFatigued is true");
      assert.equal(result.enduranceAfter, 0, "endurance is 0");
      await unitActor.update({ "system.commanderActorId": commanderActor.id, "system.armorFatigue": 0, "system.engaged": false, "system.endurance": 3 });
    });
  });

  describe("fatigue penalty in rollMassCombatAttack", () => {
    it("[MASS-EXHAUSTION-04] fatiguePenalty=-2 in message flags when endurance=0", async () => {
      await unitActor.update({ "system.endurance": 0 });
      const fresh = game.actors.get(unitActor.id);
      const msgsBefore = game.messages.size;
      await rollMassCombatAttack(fresh, { explicitTargetActor: defenderActor });
      assert.ok(game.messages.size > msgsBefore, "attack card posted");
      const msg = game.messages.contents[game.messages.size - 1];
      const flags = msg?.flags?.exalted2e?.massCombatAttack;
      assert.equal(flags?.fatiguePenalty, -2, "fatiguePenalty is -2");
      await unitActor.update({ "system.endurance": 3 });
    });
  });

  describe("rollCharge posts a chat card", () => {
    // Fails if: rollCharge stops rendering the unit's name, pool, successes/difficulty and the
    // endurance spend into the posted card, or stops charging the endurance on success.
    it("[MASS-EXHAUSTION-05] posts a chat card without error", async () => {
      await unitActor.update({
        "system.commanderActorId": commanderActor.id, "system.armorFatigue": 0, "system.endurance": 3
      });
      const fresh = game.actors.get(unitActor.id);
      const beforeIds = new Set(game.messages.map(m => m.id));
      const restore = stubEvaluateSuccesses([20]);
      try {
        const state = await rollCharge(fresh);
        const cards = newMessagesSince(beforeIds);
        assert.equal(cards.length, 1, "exactly one charge card posted");
        const html = cards[0].content;
        assert.isTrue(state.success, "20 stubbed successes beat the charge difficulty");
        assert.include(html, unitActor.name, "card names the charging unit");
        assert.include(html, `${game.i18n.localize("EX2E.Pool")}: 10`, "card shows pool 10 (commander Cha 5 + War 5)");
        assert.include(html, `${game.i18n.localize("EX2E.Successes")}: 20`, "card shows the successes");
        assert.include(html, `${game.i18n.localize("EX2E.Difficulty")}: ${state.difficulty}`, "card shows the difficulty");
        assert.include(html, "3 → 2", "card shows the endurance spend");
        assert.equal(game.actors.get(unitActor.id).system.endurance, 2, "endurance charged on success");
      } finally {
        restore();
        await ChatMessage.deleteDocuments(newMessagesSince(beforeIds).map(m => m.id));
        await unitActor.update({ "system.endurance": 3 });
      }
    });
  });

  describe("rollExhaustion with charged=true does not throw", () => {
    // Fails if: rollExhaustion stops adding +1 difficulty for a charged unit, or stops posting
    // the result into the card.
    it("[MASS-EXHAUSTION-06] completes without error when no active combat", async () => {
      await unitActor.update({
        "system.commanderActorId": commanderActor.id, "system.armorFatigue": 0,
        "system.endurance": 3, "system.engaged": false
      });
      const fresh = game.actors.get(unitActor.id);
      const beforeIds = new Set(game.messages.map(m => m.id));
      const restore = stubEvaluateSuccesses([20]);
      try {
        const result = await rollExhaustion(fresh, { charged: true });
        // armorFatigue 0 -> base 1; morale 2 -> no reduction; not engaged; charged -> +1.
        assert.equal(result.difficulty, 2, "charged exhaustion difficulty is 2");
        assert.isTrue(result.success, "20 stubbed successes pass");
        assert.equal(result.enduranceAfter, 3, "endurance unchanged on success");
        const cards = newMessagesSince(beforeIds);
        assert.equal(cards.length, 1, "one exhaustion card posted");
        assert.include(cards[0].content, unitActor.name, "card names the unit");
        assert.include(cards[0].content, `${game.i18n.localize("EX2E.Difficulty")}: 2`, "card shows difficulty 2");
      } finally {
        restore();
        await ChatMessage.deleteDocuments(newMessagesSince(beforeIds).map(m => m.id));
      }
    });
  });

  describe("performSignalUnits posts chat card with relay count", () => {
    it("[MASS-EXHAUSTION-07] posts a card and returns relays count", async () => {
      await unitActor.update({ "system.relays": 2 });
      const fresh = game.actors.get(unitActor.id);
      const msgsBefore = game.messages.size;
      const result = await performSignalUnits(fresh);
      assert.ok(game.messages.size > msgsBefore, "signal card posted");
      assert.equal(result.relays, 2, "relay count in result");
      await unitActor.update({ "system.relays": 0 });
    });
  });
}
