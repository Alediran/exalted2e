// tests/quench/live/sorcery-cards.mjs
// Ephemeral UI Phase 10, Batch D: the spell cast card and the Greater Sign card, with Undo.
import { assertTestWorld }       from "../_helpers/world.mjs";
import { sweep }                 from "../_helpers/cleanup.mjs";
import { createTempCharacter }   from "../_helpers/actors.mjs";
import { createTempSpell }       from "../_helpers/items.mjs";
import { stubSorceryCastDialog } from "../_helpers/dialogs.mjs";

const live = () => game.exalted2e.live;

async function withSetting(value, fn) {
  const prev = game.settings.get("exalted2e", "ephemeralUi");
  await game.settings.set("exalted2e", "ephemeralUi", value);
  try { return await fn(); }
  finally { await game.settings.set("exalted2e", "ephemeralUi", prev); }
}

const messageIds = () => new Set(game.messages.contents.map(m => m.id));
const addedSince = before => game.messages.contents.filter(m => !before.has(m.id));
const logged = type => live().log.entries().filter(e => e.type === type);

// Same setup as SORCERY-SHAPING-13: a caster who can cast out of combat, spell costs 5m and 1wp.
async function makeCaster(name) {
  const actor = await createTempCharacter({ name });
  await actor.update({
    "system.essence.value":          5,
    "system.motes.peripheral.value": 30,
    "system.motes.peripheral.max":   30,
    "system.motes.personal.value":   10,
    "system.motes.personal.max":     10,
    "system.willpower.value":        5,
    "system.willpower.max":          5,
    "system.sorcery.initiation":     1,
  });
  return actor;
}

/** Cast through the real out-of-combat flow, which ends in postCastChatCard. */
async function castSpell(spell) {
  await stubSorceryCastDialog([{ ok: true }]);
  const { castSpellFlow } = await import("../../../module/ui/cast-spell-flow.mjs");
  await castSpellFlow(spell);
}

export function registerLiveSorceryCards(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Live sorcery cards", () => {
    before(() => assertTestWorld());
    afterEach(async () => { live().resetForTests?.(); await sweep(); });

    // Fails if: with the setting on, the spell cast card still posts a ChatMessage, or nothing is logged, or the entry has no spell undo.
    it("[LIVE-SORC-01] setting on: a spell cast logs an entry with a spell undo and posts no ChatMessage", async function () {
      const actor = await makeCaster("Q-SORC-01");
      const spell = await createTempSpell(actor, { name: "Q Fire Dart", circle: 1, motes: 5, willpower: 1 });
      await withSetting(true, async () => {
        const before = messageIds();
        await castSpell(spell);
        assert.equal(addedSince(before).filter(m => m.flags?.exalted2e?.spellCast).length, 0, "no spell-cast ChatMessage");
        const entry = logged("sorcery.spellCast").find(e => e.title === "Q Fire Dart");
        assert.ok(entry, "log has the cast");
        assert.equal(entry.undo?.kind, "spell");
        assert.equal(entry.undo.record.actorId, actor.id);
      });
    });

    // Fails if: Undo on a spell cast entry does not give the motes back.
    it("[LIVE-SORC-02] setting on: Undo of a spell cast refunds the motes", async function () {
      const actor = await makeCaster("Q-SORC-02");
      const spell = await createTempSpell(actor, { name: "Q Fire Dart", circle: 1, motes: 5, willpower: 1 });
      await withSetting(true, async () => {
        await castSpell(spell);
        const entry = logged("sorcery.spellCast").find(e => e.title === "Q Fire Dart");
        assert.ok(entry, "log has the cast");
        assert.isTrue(await live().undo({ id: entry.id, title: entry.title, undo: entry.undo }), "undo ran");
        assert.equal(actor.system.motes.peripheral.value, 30, "5 motes came back");
        assert.equal(actor.system.willpower.value, 5, "the willpower came back");
      });
    });

    // Fails if: with the setting off, the spell cast card stops posting or loses its spellCast flag.
    it("[LIVE-SORC-03] setting off: a spell cast still posts the card with the spellCast flag", async function () {
      const actor = await makeCaster("Q-SORC-03");
      const spell = await createTempSpell(actor, { name: "Q Fire Dart", circle: 1, motes: 5, willpower: 1 });
      await withSetting(false, async () => {
        const before = messageIds();
        await castSpell(spell);
        const cards = addedSince(before).filter(m => m.flags?.exalted2e?.spellCast);
        assert.equal(cards.length, 1, "one spell-cast ChatMessage");
        assert.include(cards[0].content, "btn-reverse-spell");
        assert.equal(logged("sorcery.spellCast").length, 0, "nothing logged");
      });
    });

    async function makeSidereal(name) {
      const actor = await createTempCharacter({ name });
      await actor.update({
        "system.exaltType":              "sidereal",
        "system.essence.value":          4,
        "system.motes.peripheral.value": 20,
      });
      const [item] = await actor.createEmbeddedDocuments("Item", [{
        name: "Q Greater Sign", type: "animapower",
        system: { exaltType: "sidereal", caste: "journeys", isGreaterSign: true, active: false },
      }]);
      return { actor, item };
    }

    // Fails if: with the setting on, activating a Greater Sign still posts the card, or Undo does not give the motes back and switch the sign off.
    it("[LIVE-SORC-04] setting on: a Greater Sign logs an entry, posts no card, and Undo reverses it", async function () {
      const { _activateGreaterSign } = await import("../../../module/sheets/actor/character-sheet.mjs");
      const { actor, item } = await makeSidereal("Q-SORC-04");
      await withSetting(true, async () => {
        const before = messageIds();
        assert.isTrue(await _activateGreaterSign(actor, item), "activation succeeded");
        assert.equal(addedSince(before).filter(m => m.flags?.exalted2e?.signActivation).length, 0, "no sign ChatMessage");
        const entry = logged("charm.greaterSign").find(e => e.title === "Q Greater Sign");
        assert.ok(entry, "log has the sign");
        assert.equal(entry.undo?.kind, "sign");
        assert.equal(actor.system.motes.peripheral.value, 10, "10 motes spent");
        assert.isTrue(await live().undo({ id: entry.id, title: entry.title, undo: entry.undo }), "undo ran");
        assert.equal(actor.system.motes.peripheral.value, 20, "motes refunded");
        assert.isFalse(actor.items.get(item.id).system.active, "sign switched off");
      });
    });

    // Fails if: with the setting off, the Greater Sign card stops posting or loses the signActivation flag.
    it("[LIVE-SORC-05] setting off: a Greater Sign still posts the card with the signActivation flag", async function () {
      const { _activateGreaterSign } = await import("../../../module/sheets/actor/character-sheet.mjs");
      const { actor, item } = await makeSidereal("Q-SORC-05");
      await withSetting(false, async () => {
        const before = messageIds();
        assert.isTrue(await _activateGreaterSign(actor, item), "activation succeeded");
        const cards = addedSince(before).filter(m => m.flags?.exalted2e?.signActivation);
        assert.equal(cards.length, 1, "one sign ChatMessage");
        assert.equal(logged("charm.greaterSign").length, 0, "nothing logged");
      });
    });
  });
}
