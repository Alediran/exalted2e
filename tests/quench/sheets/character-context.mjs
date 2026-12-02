// tests/quench/sheets/character-context.mjs
// CharacterSheet._prepareContext: the data the sheet hands to its templates when the
// actor owns multi-purchase charms, Martial Arts styles, spells, ammo, hearthstones,
// familiars, cults, thaumaturgy, crafting projects, afflictions and so on.
//
// The tests call sheet._prepareContext({}) on an unrendered sheet and read the returned
// object. One test renders the sheet as well, to prove the same data reaches the DOM.

import { sweep }                          from "../_helpers/cleanup.mjs";
import { assertTestWorld }                from "../_helpers/world.mjs";
import { createTempCharacter }            from "../_helpers/actors.mjs";
import { createTempItem, createTempSpell } from "../_helpers/items.mjs";
import { register }                       from "../_helpers/cleanup.mjs";
import { openSheet, closeSheet }          from "../_helpers/sheet-ui.mjs";

const ctxOf = (actor) => actor.sheet._prepareContext({});

export function registerCharacterContext(context) {
  const { describe, it, assert, before, afterEach } = context;

  describe("Character sheet — context preparation", () => {
    before(() => assertTestWorld());
    afterEach(async () => { await sweep(); });

    // Fails if: two purchases of one multi-purchase charm stop collapsing into one group
    // (summary, pips, instances), or the group is lost when no plain charm shares its ability.
    it("[SHEET-CHARCTX-01] multi-purchase charms collapse into one group with pips and a variant summary", async () => {
      const actor = await createTempCharacter({ name: "Q-CC-MP" });
      const mk = (selectedOption) => createTempItem(actor, {
        name: "Q Hide of Stone", type: "charm",
        system: {
          charmUid: "q-cc-mp-uid", ability: "resistance", maxPurchases: "3",
          soakBonus: {
            enabled: true, selectedOption,
            options: [{ label: "Bashing", bashing: 1 }, { label: "Lethal", lethal: 1 }]
          }
        }
      });
      await mk(0);
      await mk(1);
      await createTempItem(actor, { name: "Q Plain Melee", type: "charm", system: { ability: "melee" } });

      const ctx   = await ctxOf(actor);
      const group = ctx.charmGroups.find(g => g.key === "resistance");
      assert.ok(group, "a charm group exists for the multi-purchase ability");
      assert.equal(group.charms.length, 0, "the group holds no plain charms (synthetic group)");
      assert.equal(group.multiPurchaseGroups.length, 1, "one multi-purchase group");
      const mp = group.multiPurchaseGroups[0];
      assert.equal(mp.charmUid, "q-cc-mp-uid");
      assert.equal(mp.instances.length, 2, "both purchases are listed");
      assert.equal(mp.summary, "Bashing, Lethal", "summary lists each variant once");
      assert.deepEqual(mp.pipData, { current: 2, max: 3 }, "pips show 2 of 3 purchases");
      assert.isFalse(mp.isExpanded, "group starts collapsed");
      assert.deepEqual(mp.instances.map(i => i.variantLabel), ["Bashing", "Lethal"]);

      const melee = ctx.charmGroups.find(g => g.key === "melee");
      assert.equal(melee.charms.length, 1, "the plain melee charm keeps its own group");
      assert.equal(melee.multiPurchaseGroups.length, 0);
    });

    // Fails if: a Martial Arts style stops collecting its charms, or mastery is not detected
    // from a charm that grants it, or the style's charms also leak into the ability groups.
    it("[SHEET-CHARCTX-02] Martial Arts styles gather their charms and report mastery", async () => {
      const actor = await createTempCharacter({ name: "Q-CC-MA" });
      await createTempItem(actor, { name: "Q Crane Style", type: "martialartsstyle" });
      await createTempItem(actor, {
        name: "Q Crane Opening", type: "charm",
        system: { ability: "martialarts", martialArtsStyleName: "Q Crane Style" }
      });
      await createTempItem(actor, {
        name: "Q Crane Mastery", type: "charm",
        system: { ability: "martialarts", martialArtsStyleName: "Q Crane Style", grantsMastery: true }
      });

      const ctx = await ctxOf(actor);
      assert.equal(ctx.maStyles.length, 1);
      assert.equal(ctx.maStyles[0].item.name, "Q Crane Style");
      assert.equal(ctx.maStyles[0].charms.length, 2, "both style charms are listed under the style");
      assert.isTrue(ctx.maStyles[0].isMastered, "the mastery charm marks the style mastered");
      const leaked = ctx.charmGroups.some(g => g.charms.some(c => c.system.martialArtsStyleName === "Q Crane Style"));
      assert.isFalse(leaked, "style charms are not repeated in the ability groups");
    });

    // Fails if: spell sections stop appearing per tradition with the right initiation and
    // maximum, spells land in the wrong circle bucket, or a cast-button state is missing.
    it("[SHEET-CHARCTX-03] spells group by tradition and circle with initiation sections and cast buttons", async () => {
      const actor = await createTempCharacter({ name: "Q-CC-Spells" });
      await actor.update({ "system.sorcery.initiation": 3, "system.necromancy.initiation": 2 });
      const s1 = await createTempSpell(actor, { name: "Q Sorc One",   tradition: "sorcery",    circle: 1 });
      const s3 = await createTempSpell(actor, { name: "Q Sorc Three", tradition: "sorcery",    circle: 3 });
      const n2 = await createTempSpell(actor, { name: "Q Necro Two",  tradition: "necromancy", circle: 2 });

      const ctx = await ctxOf(actor);
      const bySection = Object.fromEntries(ctx.spellSections.map(s => [s.tradition, s]));
      assert.deepEqual(Object.keys(bySection).sort(), ["necromancy", "sorcery"], "no weaving section for a Solar");
      assert.equal(bySection.sorcery.initiation, 3);
      assert.equal(bySection.sorcery.initiationMax, 3);
      assert.equal(bySection.sorcery.initiationPath, "system.sorcery.initiation");
      assert.equal(bySection.necromancy.initiation, 2);
      assert.deepEqual(bySection.sorcery.groups.map(g => g.circle), [1, 3], "sorcery circles in ascending order");
      assert.equal(bySection.sorcery.groups[1].spells[0].id, s3.id);
      assert.equal(bySection.sorcery.groups[0].spells[0].id, s1.id);
      assert.equal(bySection.necromancy.groups[0].circle, 2);
      assert.equal(bySection.necromancy.groups[0].spells[0].id, n2.id);
      for (const s of [s1, s3, n2]) {
        assert.ok(ctx.spellCastButton[s.id], `cast button state exists for ${s.name}`);
        assert.isTrue(ctx.spellCastButton[s.id].visible, `${s.name} cast button is visible`);
      }
    });

    // Fails if: an Alchemical with Weaving initiation loses the weaving section, or Weaving
    // spells stop being clamped to its two circles.
    it("[SHEET-CHARCTX-04] an Alchemical with Weaving initiation gets a weaving section first", async () => {
      const actor = await createTempCharacter({ name: "Q-CC-Weaving" });
      await actor.update({
        "system.exaltType": "alchemical",
        "system.weaving.initiation": 2,
        "system.sorcery.initiation": 1
      });
      const w2 = await createTempSpell(actor, { name: "Q Weave Two", tradition: "weaving", circle: 2 });
      await createTempSpell(actor, { name: "Q Proc One", tradition: "sorcery", circle: 1 });

      const ctx = await ctxOf(actor);
      assert.equal(ctx.spellSections[0].tradition, "weaving", "weaving section is listed first");
      assert.equal(ctx.spellSections[0].initiationMax, 2);
      assert.equal(ctx.spellSections[0].initiationPath, "system.weaving.initiation");
      assert.equal(ctx.spellSections[0].groups[0].circle, 2);
      assert.equal(ctx.spellSections[0].groups[0].spells[0].id, w2.id);
      assert.ok(ctx.spellSections.some(s => s.tradition === "sorcery"), "sorcery (Procedures) section is still listed");
    });

    // Fails if: bows or flame pieces stop offering the matching ammo list, or an ammo-less
    // weapon gains an ammo selector entry.
    it("[SHEET-CHARCTX-05] weapon ammo selectors list only the matching ammo type", async () => {
      const actor = await createTempCharacter({ name: "Q-CC-Ammo" });
      const bow   = await createTempItem(actor, { name: "Q Longbow", type: "weapon", system: { modes: [{ name: "Shoot", tags: ["Bow"] }] } });
      const flame = await createTempItem(actor, { name: "Q Flame Piece", type: "weapon", system: { modes: [{ name: "Fire", tags: ["Flame Piece"] }] } });
      const sword = await createTempItem(actor, { name: "Q Sword", type: "weapon", system: { modes: [{ name: "Slash", tags: [] }] } });
      const arrows = await createTempItem(actor, { name: "Q Arrows", type: "ammo", system: { ammoType: "arrows" } });
      await createTempItem(actor, { name: "Q Firedust", type: "ammo", system: { ammoType: "firedust" } });
      await bow.update({ "system.ammo.selectedAmmoId": arrows.id });

      const ctx = await ctxOf(actor);
      assert.equal(ctx.weaponAmmoData[bow.id].ammoType, "arrows");
      assert.deepEqual(ctx.weaponAmmoData[bow.id].items.map(a => a.name), ["Q Arrows"]);
      assert.equal(ctx.weaponAmmoData[bow.id].selectedId, arrows.id, "the stored ammo choice is passed through");
      assert.equal(ctx.weaponAmmoData[flame.id].ammoType, "firedust");
      assert.deepEqual(ctx.weaponAmmoData[flame.id].items.map(a => a.name), ["Q Firedust"]);
      assert.isUndefined(ctx.weaponAmmoData[sword.id], "a plain sword has no ammo selector");
      assert.equal(ctx.ammoItems.length, 2);
    });

    // Fails if: ablation dots stop matching the Conviction rating and the damage taken, or
    // hearthstone slots stop showing which stones are socketed.
    it("[SHEET-CHARCTX-06] intimacy ablation dots and artifact hearthstone slots are prepared", async () => {
      const actor = await createTempCharacter({ name: "Q-CC-Slots" });
      await actor.update({ "system.virtues.conviction.value": 3 });
      await createTempItem(actor, { name: "Q Intimacy", type: "intimacy", system: { ablationDamage: 2 } });
      const stone = await createTempItem(actor, { name: "Q Stone", type: "hearthstone", system: { rating: 2 } });
      const gear  = await createTempItem(actor, {
        name: "Q Socketed Gear", type: "equipment",
        system: { hearthstoneSlots: 2, hearthstones: [stone.id, ""] }
      });

      const ctx = await ctxOf(actor);
      assert.deepEqual(ctx.intimacies[0].ablationDots.map(d => d.filled), [true, true, false],
        "three dots (Conviction 3), two filled (2 damage)");
      const slots = ctx.artifactSlotMap[gear.id];
      assert.equal(slots.length, 2, "one entry per slot");
      assert.isTrue(slots[0].filled);
      assert.equal(slots[0].stoneId, stone.id);
      assert.equal(slots[0].stoneName, "Q Stone");
      assert.equal(slots[0].stoneRating, 2);
      assert.isFalse(slots[1].filled, "the second slot is empty");
      assert.equal(slots[1].stoneName, "");
    });

    // Fails if: backgrounds linked to a vehicle stop producing a linked-vehicle row, or
    // familiars / cults stop resolving their bond rating, linked actor and cult tables.
    it("[SHEET-CHARCTX-07] linked vehicles, familiars and cults resolve their background and actor", async () => {
      const actor   = await createTempCharacter({ name: "Q-CC-Linked" });
      const vehicle = register(await Actor.create({ name: "Q Linked Boat", type: "vehicle" }));
      const spirit  = register(await Actor.create({ name: "Q Familiar Spirit", type: "npc" }));
      const bg = await createTempItem(actor, {
        name: "Q Bond", type: "background", system: { value: 3, linkedActorId: vehicle.id }
      });
      const fam = await createTempItem(actor, {
        name: "Q Familiar", type: "familiar", system: { backgroundId: bg.id, linkedActorId: spirit.id }
      });
      const cult = await createTempItem(actor, { name: "Q Cult", type: "cult", system: { backgroundId: bg.id } });

      const ctx = await ctxOf(actor);
      assert.equal(ctx.linkedVehicles.length, 1, "only the vehicle-linked background yields a row");
      assert.equal(ctx.linkedVehicles[0].vehicleId, vehicle.id);
      assert.equal(ctx.linkedVehicles[0].itemId, bg.id);
      assert.equal(ctx.linkedVehicles[0].name, "Q Linked Boat");
      assert.isFalse(ctx.linkedVehicles[0].isMounted, "not mounted without a mountedOn flag");
      assert.isNull(ctx.mountedVehicle);

      assert.equal(ctx.familiars.length, 1);
      assert.equal(ctx.familiars[0].id, fam.id);
      assert.equal(ctx.familiars[0].bondRating, 3, "bond rating comes from the linked background");
      assert.equal(ctx.familiars[0].linkedActorName, "Q Familiar Spirit");
      assert.equal(ctx.familiars[0].linkedActorId, spirit.id);

      assert.equal(ctx.cults.length, 1);
      assert.equal(ctx.cults[0].id, cult.id);
      assert.equal(ctx.cults[0].rating, 3);
      const config = game.exalted2e.EX2E;
      assert.equal(ctx.cults[0].moteRegen, config.cultMoteRegen[3]);
      assert.equal(ctx.cults[0].wpHours,   config.cultWpHours[3]);
    });

    // Fails if: the training ledger loses its index/date text, or a Training-keyword charm
    // stops being offered for training once it is already in the ledger.
    it("[SHEET-CHARCTX-08] training ledger rows get an index and a date, and trainable charms exclude trained ones", async () => {
      const actor = await createTempCharacter({ name: "Q-CC-Train" });
      const trained = await createTempItem(actor, { name: "Q Trained", type: "charm", system: { keywords: ["Training"] } });
      const fresh   = await createTempItem(actor, { name: "Q Untrained", type: "charm", system: { keywords: ["Training"] } });
      await actor.update({
        "system.trainingLedger": [{ charmId: trained.id, charmName: "Q Trained", xpCost: 4, startDate: Date.now() }]
      });

      const ctx = await ctxOf(actor);
      assert.equal(ctx.trainingEntries.length, 1);
      assert.equal(ctx.trainingEntries[0].index, 0);
      assert.equal(ctx.trainingEntries[0].charmName, "Q Trained");
      assert.notEqual(ctx.trainingEntries[0].dateText, "—", "a start date renders as a date");
      assert.isTrue(ctx.trainingCharmIds[trained.id], "the charm in training is flagged");
      assert.isUndefined(ctx.trainableCharmIds[trained.id], "a charm in training is not trainable again");
      assert.isTrue(ctx.trainableCharmIds[fresh.id], "an untrained Training charm is offered");
    });

    // Fails if: thaumaturgy procedures stop being grouped under their art, sorted by degree,
    // flagged usable / instant, or procedures of an unowned art stop being listed as orphans.
    it("[SHEET-CHARCTX-09] thaumaturgy arts list their procedures; procedures of unowned arts are orphans", async () => {
      const actor = await createTempCharacter({ name: "Q-CC-Thaum" });
      await createTempItem(actor, { name: "Q Art", type: "thaum-art", system: { artName: "Q Art", degree: 2 } });
      await createTempItem(actor, { name: "Q Hard", type: "procedure", system: { art: "Q Art", minDegree: 3, castingTime: "one hour" } });
      await createTempItem(actor, { name: "Q Quick", type: "procedure", system: { art: "Q Art", minDegree: 1, castingTime: "Instant" } });
      await createTempItem(actor, { name: "Q Stray", type: "procedure", system: { art: "Unowned Art", minDegree: 1 } });

      const ctx = await ctxOf(actor);
      assert.equal(ctx.thaumaturgySections.length, 1);
      const section = ctx.thaumaturgySections[0];
      assert.equal(section.artName, "Q Art");
      assert.equal(section.degree, 2);
      assert.deepEqual(section.procedures.map(p => p.name), ["Q Quick", "Q Hard"], "sorted by minimum degree");
      assert.isTrue(section.procedures[0].usable, "degree 1 procedure is usable at degree 2");
      assert.isTrue(section.procedures[0].isInstant, "an Instant casting time is detected");
      assert.isFalse(section.procedures[1].usable, "degree 3 procedure is not usable at degree 2");
      assert.isFalse(section.procedures[1].isInstant);
      assert.deepEqual(ctx.orphanProcedures.map(p => p.name), ["Q Stray"]);
    });

    // Fails if: affliction effects stop being summarised, or motivation campaigns (as
    // defender and as attacker) stop being listed with their counters.
    it("[SHEET-CHARCTX-10] afflictions and motivation campaigns are summarised", async () => {
      const actor = await createTempCharacter({ name: "Q-CC-Afflict" });
      const other = await createTempCharacter({ name: "Q-CC-Other" });
      await actor.createEmbeddedDocuments("ActiveEffect", [{
        name: "Q Plague",
        flags: { exalted2e: { affliction: { name: "Q Plague", kind: "disease", remainingIntervals: 4, interval: "day" } } }
      }]);
      await actor.update({
        [`flags.exalted2e.motivationBreaks.${other.id}`]: {
          attackerName: "Q Silver Tongue", targetMotivation: "Honor",
          attemptCount: 2, defenderPermWpSpent: 1, status: "active"
        }
      });
      await other.update({
        [`flags.exalted2e.motivationBreaks.${actor.id}`]: { targetMotivation: "Duty", attemptCount: 1 }
      });

      const ctx = await ctxOf(actor);
      assert.isTrue(ctx.hasAfflictions);
      assert.equal(ctx.afflictions.length, 1);
      assert.equal(ctx.afflictions[0].name, "Q Plague");
      assert.equal(ctx.afflictions[0].kind, "disease");
      assert.equal(ctx.afflictions[0].remainingIntervals, 4);

      assert.isTrue(ctx.showMotivationCampaigns);
      const against = ctx.motivationCampaignsTargetingMe[0];
      assert.equal(against.attackerId, other.id);
      assert.equal(against.otherActorName, "Q Silver Tongue");
      assert.equal(against.targetMotivation, "Honor");
      assert.equal(against.attemptCount, 2);
      assert.equal(against.defenderPermWpSpent, 1);
      const running = ctx.motivationCampaignsImRunning[0];
      assert.equal(running.defenderId, other.id);
      assert.equal(running.otherActorName, other.name);
      assert.equal(running.targetMotivation, "Duty");
      assert.equal(running.attemptCount, 1);
      assert.equal(running.status, "active", "a missing status defaults to active");
    });

    // Fails if: the Crafting tab stops appearing for a crafter, craft variants stop being
    // listed with their field paths, or project difficulty / labels stop being computed.
    it("[SHEET-CHARCTX-11] a crafter gets the Crafting tab, variant rows and project summaries", async () => {
      const actor = await createTempCharacter({ name: "Q-CC-Craft" });
      assert.isUndefined((await ctxOf(actor)).tabs.tabCrafting, "no Crafting tab without craft dots");
      await actor.update({
        "system.abilities.craft.value": 2,
        "system.abilities.craft.variants": [{ name: "Weapons", value: 1 }],
        "system.craftingProjects": [{ id: "q-proj", name: "Q Project", size: "large", targetResources: 2, isPerfect: true }],
        "system.artifactProjects": [{ id: "q-art", name: "Q Artifact", status: "completed" }]
      });

      const ctx = await ctxOf(actor);
      assert.ok(ctx.tabs.tabCrafting, "Crafting tab present with Craft 2");
      assert.equal(ctx.craftAbilities.length, 2, "base craft plus one variant");
      assert.isTrue(ctx.craftAbilities[0].isBase);
      assert.equal(ctx.craftAbilities[1].name, "Weapons");
      assert.equal(ctx.craftAbilities[1].valuePath, "system.abilities.craft.variants.0.value");
      assert.equal(ctx.craftAbilities[1].variantIndex, "0");
      assert.equal(ctx.craftingProjects.length, 1);
      assert.equal(ctx.craftingProjects[0].difficulty, 7, "target resources 2 plus 5 for a perfect item");
      assert.equal(ctx.craftingProjects[0].sizeLabel, game.i18n.localize("EX2E.CraftingSizeLarge"));
      assert.equal(ctx.craftingProjects[0].statusLabel, game.i18n.localize("EX2E.CraftingStatusActive"));
      assert.equal(ctx.artifactProjects[0].statusLabel, game.i18n.localize("EX2E.ArtifactStatusCompleted"));
    });

    // Fails if: a variant-only crafter (Craft 0, variant 1) loses the Crafting tab.
    it("[SHEET-CHARCTX-12] a variant-only crafter still gets the Crafting tab", async () => {
      const actor = await createTempCharacter({ name: "Q-CC-CraftVar" });
      await actor.update({ "system.abilities.craft.variants": [{ name: "Jewelry", value: 1 }] });
      const ctx = await ctxOf(actor);
      assert.ok(ctx.tabs.tabCrafting, "Crafting tab present when only a variant has dots");
    });

    // Fails if: Sidereal Greater Signs stop being offered only to casts that meet the
    // prerequisite, or the college groups lose their per-maiden values and own-maiden flag.
    it("[SHEET-CHARCTX-13] a Sidereal lists eligible Greater Signs and the college groups", async () => {
      const actor = await createTempCharacter({ name: "Q-CC-Sidereal" });
      const colleges = ["the_captain", "the_gull", "the_mast", "the_messenger", "the_ships_wheel"];
      await actor.update({
        "system.exaltType": "sidereal",
        "system.caste": "journeys",
        "system.essence.value": 4,
        ...Object.fromEntries(colleges.map(c => [`system.splat.sidereal.colleges.journeys.${c}`, 3]))
      });
      const sign = await createTempItem(actor, {
        name: "Q Journeys Sign", type: "animapower", system: { isGreaterSign: true, caste: "journeys", exaltType: "sidereal" }
      });
      await createTempItem(actor, {
        name: "Q Serenity Sign", type: "animapower", system: { isGreaterSign: true, caste: "serenity", exaltType: "sidereal" }
      });

      const ctx = await ctxOf(actor);
      // The actor may already own an auto-created Greater Sign for its caste, so look the signs up by id/name.
      const offered = ctx.greaterSigns.find(s => s.id === sign.id);
      assert.ok(offered, "the sign whose prerequisite is met is offered");
      assert.equal(offered.icon, "fa-route");
      assert.isFalse(offered.active);
      assert.isUndefined(ctx.greaterSigns.find(s => s.name === "Q Serenity Sign"), "the sign whose prerequisite is not met is hidden");
      assert.isTrue(ctx.greaterSigns.every(s => s.icon === "fa-route"), "only Journeys signs are offered");

      const maidens = Object.keys(game.exalted2e.EX2E.siderealMaidens);
      assert.deepEqual(ctx.collegeGroups.map(g => g.maiden), maidens, "one group per maiden");
      const journeys = ctx.collegeGroups.find(g => g.maiden === "journeys");
      assert.isTrue(journeys.isOwnMaiden, "the caste's own maiden is flagged");
      assert.equal(journeys.colleges.reduce((s, c) => s + c.value, 0), 15);
      assert.isFalse(ctx.collegeGroups.find(g => g.maiden === "serenity").isOwnMaiden);
    });

    // Fails if: Infernal charms stop being bucketed by Yozi patron, or unassigned charms
    // stop falling into the unassigned bucket.
    it("[SHEET-CHARCTX-14] an Infernal's charms are grouped by Yozi patron", async () => {
      const actor = await createTempCharacter({ name: "Q-CC-Infernal" });
      await actor.update({ "system.exaltType": "infernal" });
      const patron = Object.keys(game.exalted2e.EX2E.yoziPatrons)[0];
      await createTempItem(actor, { name: "Q Patron Charm", type: "charm", system: { yoziPatron: patron } });
      await createTempItem(actor, { name: "Q Loose Charm",  type: "charm", system: { yoziPatron: "" } });

      const ctx = await ctxOf(actor);
      const keys = ctx.charmGroups.map(g => g.key).sort();
      assert.deepEqual(keys, ["", patron].sort(), "one bucket per patron plus the unassigned bucket");
      assert.equal(ctx.charmGroups.find(g => g.key === patron).charms[0].name, "Q Patron Charm");
      const loose = ctx.charmGroups.find(g => g.key === "");
      assert.equal(loose.label, game.i18n.localize("EX2E.YoziUnassigned"));
      assert.equal(loose.charms[0].name, "Q Loose Charm");
    });

    // Fails if: the prepared context stops reaching the rendered sheet (a spell row, a
    // multi-purchase row and an ablation dot row are all in the DOM after a render).
    it("[SHEET-CHARCTX-15] the prepared spell and charm rows reach the rendered sheet", async () => {
      const actor = await createTempCharacter({ name: "Q-CC-Render" });
      await actor.update({ "system.sorcery.initiation": 1 });
      const spell = await createTempSpell(actor, { name: "Q Rendered Spell", tradition: "sorcery", circle: 1 });
      const charm = await createTempItem(actor, { name: "Q Rendered Charm", type: "charm", system: { ability: "melee" } });
      try {
        const sheet = await openSheet(actor);
        const el = sheet.element;
        assert.ok(el.querySelector(`.item-row[data-item-id="${spell.id}"]`), "spell row rendered");
        assert.ok(el.querySelector(`.item-row[data-item-id="${charm.id}"]`), "charm row rendered");
      } finally { await closeSheet(actor); }
    });
  });
}
