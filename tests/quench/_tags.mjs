// tests/quench/_tags.mjs
// Registry of Quench test tags. Pure data: no Foundry globals, no imports, so
// both Node (tools/ci/quench-tags.mjs, Vitest) and Foundry can load it.
//
// A tag has the form AREA-FEATURE-NN, for example CHAT-GMPOOL-03.
// This file lists each allowed "AREA-FEATURE" code once:
//   folder   the folder under tests/quench/ that holds the tests
//   file     the one file in that folder that holds only this code's tests
//   meaning  one line: what the tests cover
//
// To add a test: pick the code of the file it belongs in and give it the next number
// (run `npm run quench:tags` to see problems). To add a new file, add its code here first.
// Keep the keys sorted.

/**
 * false: tests/quench/tags.test.mjs only reports tag problems (it still passes).
 * true:  any tag problem fails Vitest.
 */
export const ENFORCE_TAGS = true;

export const TAG_AREAS = {
  "ATTACK-CHARMSMOKE": { folder: "combat", file: "attack-charm-smoke.mjs", meaning: "Smoke: real AttackDialog attack card and a real charm activation with Reverse" },
  "ATTACK-KNOCKBACK": { folder: "combat", file: "knockback.mjs", meaning: "Knockback, knockdown, stun and the knockdown resist roll (focused)" },
  "ATTACK-KNOCKBACKSMOKE": { folder: "combat", file: "knockback-smoke.mjs", meaning: "Knockback end to end, auto and manual apply (smoke; skipped in headless CI)" },
  "ATTACK-PIPELINE": { folder: "combat", file: "attack-pipeline.mjs", meaning: "rollAttack: pool, range, onslaught, DV keywords, soak and hardness snapshot" },
  "CHARM-ACTIVATION": { folder: "charms", file: "activation.mjs", meaning: "Charm activation costs, ledger, reverse, stacking and combined cards" },
  "CHARM-COMBO": { folder: "charms", file: "combo-import.mjs", meaning: "Combo charm UID remap by name on import" },
  "CHARM-COOP": { folder: "charms", file: "cooperative.mjs", meaning: "Cooperative charms: supporters, bonus dice, motes" },
  "CHARM-ECONOMICS": { folder: "charms", file: "economics.mjs", meaning: "Permanent essence and willpower costs, mastery commitment" },
  "CHARM-ESSFLOW": { folder: "charms", file: "essence-flow.mjs", meaning: "Essence Flow detection passed to the RollDialog" },
  "CHARM-FORM": { folder: "charms", file: "forms.mjs", meaning: "Form charms and synthesised charm active effects" },
  "CHARM-KEYWORD": { folder: "charms", file: "keyword-gating.mjs", meaning: "Native charm and Action-Only keyword gating" },
  "CHARM-MARTIAL": { folder: "charms", file: "martial-arts-style.mjs", meaning: "Martial Arts style item auto-add and Celestial/Sidereal MA gates" },
  "CHARM-TARGET": { folder: "charms", file: "target-effect.mjs", meaning: "Charm target effects (onHit, healing roll, internal penalty)" },
  "CHARM-UPGRADE": { folder: "charms", file: "upgrade-tiers.mjs", meaning: "Charm upgrade tiers: schema, gates and activation pipeline" },
  "CHARM-VARCOST": { folder: "charms", file: "variable-cost.mjs", meaning: "Variable mote cost: per-unit, tiered, explicit override" },
  "CHARM-WEAPON": { folder: "charms", file: "weapon-artifacts.mjs", meaning: "Weapon-like charm effects: transient and persistent weapons, tear-down paths" },
  "CHAT-FAMILY": { folder: "chat-cards", file: "card-families.mjs", meaning: "Phase 2 card types: combat, charm, sorcery, anima and GM families" },
  "CHAT-GMPOOL": { folder: "chat-cards", file: "gmpool.mjs", meaning: "GM roll pool card, its Roll button, and the button that follows the viewer" },
  "CHAT-I18N": { folder: "chat-cards", file: "i18n.mjs", meaning: "Translated card text, sentence text and short labels" },
  "CHAT-MVCARD": { folder: "chat-cards", file: "mass-villainy-cards.mjs", meaning: "Mass combat, Act of Villainy and Greater Sign cards and their owner proxy" },
  "CHAT-NOTICE": { folder: "chat-cards", file: "notices.mjs", meaning: "Phase 3 notice cards (combat, charm, oath, NPC, mass combat)" },
  "CHAT-PHASE0": { folder: "chat-cards", file: "regressions.mjs", meaning: "Phase 0 chat bug fixes: NPC quick attack, healing roll, oath botch, hazard text" },
  "CHAT-RESIST": { folder: "chat-cards", file: "resist.mjs", meaning: "Status, hazard and sensing resist cards stay done after a re-render" },
  "CHAT-SHELL": { folder: "chat-cards", file: "shell.mjs", meaning: "Chat card shell and the Phase 1 card types" },
  "CHAT-SPELL": { folder: "chat-cards", file: "spell-cards.mjs", meaning: "Spell soak, demon summon and manse cards" },
  "CHAT-STATE": { folder: "chat-cards", file: "state.mjs", meaning: "Card state helper: done buttons stored in message flags, unlinked token keys" },
  "COMBAT-AFFLICT": { folder: "combat", file: "affliction.mjs", meaning: "Poison and disease afflictions: stamp, advance, remove" },
  "COMBAT-CLINCH": { folder: "combat", file: "clinch.mjs", meaning: "Clinch and grapple state, hold, throw, release" },
  "COMBAT-COORD": { folder: "combat", file: "coordination.mjs", meaning: "Coordinated attack active effect expiry on tick" },
  "COMBAT-COVER": { folder: "combat", file: "cover-starmetal.mjs", meaning: "Cover DV bonuses, starmetal armor penalty, crippled and height effects" },
  "COMBAT-DVREFRESH": { folder: "combat", file: "dv-refresh.mjs", meaning: "DV penalty effects refreshed or kept (sticky) on combatant change" },
  "COMBAT-HUDSMOKE": { folder: "ui", file: "combat-hud-smoke.mjs", meaning: "Smoke: tick-wheel HUD, roll/begin section, action bar style" },
  "COMBAT-MOUNTED": { folder: "combat", file: "mounted.mjs", meaning: "Mounted combat: Ride caps Dodge and Parry DV" },
  "COMBAT-MULTITICK": { folder: "combat", file: "multi-tick.mjs", meaning: "Multi-tick action container: tick, complete, commit, abort, aim bonus" },
  "COMBAT-STUNT": { folder: "combat", file: "stunt-rewards.mjs", meaning: "Stunt reward banking and draining" },
  "DATA-ATTUNE": { folder: "data", file: "attunement.mjs", meaning: "Artifact attunement commitment and attunement motes" },
  "DATA-CRAFTING": { folder: "data", file: "crafting.mjs", meaning: "Crafting roll resolver and workshop" },
  "DATA-ECONSMOKE": { folder: "data", file: "resource-economy-smoke.mjs", meaning: "Smoke: purchase confirm dialog and attune shown in the sheet mote pool" },
  "DATA-HEARTH": { folder: "data", file: "hearthstone.mjs", meaning: "Hearthstone socketing and mote regeneration" },
  "DATA-MANSE": { folder: "data", file: "manse.mjs", meaning: "Manse item, powers, budget, damage and design power" },
  "DATA-MIGRATION": { folder: "data", file: "migration-runner.mjs", meaning: "Migration runner smoke" },
  "DATA-PURCHASE": { folder: "data", file: "purchase-mode.mjs", meaning: "Purchase mode enforcement and the ST bypass button" },
  "DATA-WRAPPER": { folder: "data", file: "effect-wrapper.mjs", meaning: "Effect-wrapper items: seeds, extraction onto the actor, flags" },
  "MASS-CHOKEPOINTS": { folder: "mass", file: "chokepoints.mjs", meaning: "Chokepoint defaults and attack flags" },
  "MASS-EXHAUSTION": { folder: "mass", file: "exhaustion-signals.mjs", meaning: "Exhaustion rolls, fatigue penalty and signal units" },
  "MASS-GUARD": { folder: "mass", file: "mass-guard.mjs", meaning: "Mass Guard over several actors" },
  "MASS-HEROVSUNIT": { folder: "mass", file: "hero-vs-unit.mjs", meaning: "Hero attacks a unit and a unit attacks a hero" },
  "MASS-HESITATION": { folder: "mass", file: "hesitation.mjs", meaning: "Hesitation flag set, read and cleared on a combatant" },
  "MASS-JOINWAR": { folder: "mass", file: "join-war.mjs", meaning: "Join War dialog on adding a unit combatant" },
  "MASS-RALLY": { folder: "mass", file: "rally-rout.mjs", meaning: "Rally, disband at magnitude 0 and token status on update" },
  "MASS-REGION": { folder: "mass", file: "region-behaviors.mjs", meaning: "Region behaviors: terrain modifier and hazard damage" },
  "MASS-RELAY": { folder: "mass", file: "relay-turns.mjs", meaning: "Turn unit action and relay command pool" },
  "MASS-UNITACTIONS": { folder: "mass", file: "unit-actions.mjs", meaning: "Unit actions: charge, change formation, disengage, split and merge" },
  "MASS-UNITATTACKS": { folder: "mass", file: "unit-attacks.mjs", meaning: "Mass combat roll engine: attack message, magnitude and health track cycling" },
  "MASS-UNITDV": { folder: "mass", file: "unit-dv.mjs", meaning: "Guard DV bonus and unit DV from active effects" },
  "SHEET-ACTOR": { folder: "sheets", file: "actor.mjs", meaning: "Every actor subtype sheet renders and round-trips its name" },
  "SHEET-FAIRFOLK": { folder: "sheets", file: "fairfolk.mjs", meaning: "Fair Folk sheet: caste grace abilities and charms tab" },
  "SHEET-ITEM": { folder: "sheets", file: "item.mjs", meaning: "Every item subtype sheet renders; charm, combo, manse and description editors" },
  "SHEET-SPLATMOVE": { folder: "sheets", file: "splat-relocation.mjs", meaning: "Splat fields relocated off the removed Splat tab" },
  "SOCIAL-ATTACK": { folder: "social", file: "attack.mjs", meaning: "Social attack pipeline, intimacy claims and ablation (focused)" },
  "SOCIAL-ATTACKSMOKE": { folder: "social", file: "attack-smoke.mjs", meaning: "Smoke: real SocialAttackDialog, motivation break, scene clear" },
  "SOCIAL-DEFENSE": { folder: "social", file: "defense.mjs", meaning: "Social defense step 2, UMI, social scene cleanup" },
  "SOCIAL-INFLUENCE": { folder: "social", file: "mental-influence.mjs", meaning: "Mental influence keyword effects" },
  "SORCERY-COUNTER": { folder: "sorcery", file: "countermagic.mjs", meaning: "Countermagic resolution and spell effect effects" },
  "SORCERY-SHAPING": { folder: "sorcery", file: "shaping.mjs", meaning: "Sorcery shaping, casting, abort and reverse (focused)" },
  "SORCERY-SHAPINGSMOKE": { folder: "sorcery", file: "shaping-smoke.mjs", meaning: "Smoke: real shaping dialog and abort flow" },
  "SPLAT-ANIMA": { folder: "splat/terrestrial", file: "anima.mjs", meaning: "Anima banner tiers, fade, Terrestrial flux" },
  "SPLAT-BREEDING": { folder: "splat/terrestrial", file: "breeding.mjs", meaning: "Terrestrial Breeding background bonuses" },
  "SPLAT-CASTE": { folder: "splat/lunar", file: "caste-attributes.mjs", meaning: "Lunar caste attribute flags and Heart's Blood form linkage" },
  "SPLAT-CLARITY": { folder: "splat/alchemical", file: "clarity.mjs", meaning: "Alchemical Clarity, Exemplar Charm slots, Gremlin Syndrome" },
  "SPLAT-DBT": { folder: "splat/lunar", file: "dbt.mjs", meaning: "Deadly Beastman Transformation attribute substitution" },
  "SPLAT-DESTINY": { folder: "splat/sidereal", file: "destiny.mjs", meaning: "Sidereal colleges, Destiny, Resplendent Destiny, Resplendencies, Resplendent Paradox" },
  "SPLAT-HERETICAL": { folder: "splat/dark", file: "heretical-gating.mjs", meaning: "Infernal Heretical charm gating" },
  "SPLAT-LUNARTELL": { folder: "splat/lunar", file: "tell.mjs", meaning: "Lunar Tell trait and hide toggle data" },
  "SPLAT-OVERDRIVE": { folder: "splat/alchemical", file: "overdrive.mjs", meaning: "Alchemical Overdrive pool" },
  "SPLAT-PARADOX": { folder: "splat/sidereal", file: "paradox.mjs", meaning: "Sidereal Paradox track and Pattern Bite" },
  "SPLAT-RESONANCE": { folder: "splat/dark", file: "resonance-vent.mjs", meaning: "Abyssal Resonance vent roll and stigmata" },
  "SPLAT-SHAPESHIFT": { folder: "splat/lunar", file: "shapeshift.mjs", meaning: "Lunar shapeshift form attribute substitution" },
  "SPLAT-SIGNS": { folder: "splat/sidereal", file: "greater-signs.mjs", meaning: "Sidereal Greater Signs: prereqs, activation, reversal" },
  "SPLAT-SUBMODULE": { folder: "splat/alchemical", file: "submodules.mjs", meaning: "Alchemical submodules: effective activity and activation" },
  "SPLAT-URGE": { folder: "splat/dark", file: "infernal-urge.mjs", meaning: "Infernal Urge trait and urge items" },
  "SPLAT-VILLAINY": { folder: "splat/dark", file: "act-of-villainy.mjs", meaning: "Infernal Act of Villainy roll resolution" },
  "UI-APPS": { folder: "ui", file: "app-shells.mjs", meaning: "App shells render" },
  "UI-CHARMTREE": { folder: "ui", file: "charm-tree-dialog.mjs", meaning: "Charm tree builder, dialog and Fair Folk support" },
  "UI-DIALOGS": { folder: "ui", file: "dialog-shells.mjs", meaning: "Dialog shells render" },
  "UI-STYLES": { folder: "ui", file: "computed-styles.mjs", meaning: "Computed style token resolution" },
  "VIRTUE-CHANNEL": { folder: "virtue", file: "channeling.mjs", meaning: "Virtue channeling: Willpower and virtue spend on rolls and attacks" },
  "VIRTUE-LIMITBREAK": { folder: "virtue", file: "limit-break.mjs", meaning: "Limit Break card, resolve, break effect active effect" },
  "VIRTUE-OATH": { folder: "virtue", file: "eclipse-oath.mjs", meaning: "Solar Eclipse oath-binding and oath botch button" },
  "VIRTUE-WILLPOWER": { folder: "virtue", file: "willpower-virtue-limit.mjs", meaning: "Willpower, virtue suppression, morning rest, anima step-down" },
};
