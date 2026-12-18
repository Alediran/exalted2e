/**
 * Quench test-harness entry point.
 *
 * Loaded conditionally from module/exalted2e.mjs only when the Quench
 * module is active. Registers each test batch via Quench's `quenchReady`
 * hook. Do NOT import this file outside of that gated path — it pulls in
 * the helper layer and test fixtures that the production runtime doesn't
 * need.
 */

import { withSuiteTimeout } from "./_helpers/suite-timeout.mjs";
import { withAppLeakCheck } from "./_helpers/app-leak-check.mjs";
import { withEphemeralOff } from "./_helpers/ephemeral-off.mjs";
import { addSettler } from "./_helpers/cleanup.mjs";

// ── charms ──────────────────────────────────────────────────
import { registerCharmActivation } from "./charms/activation.mjs";
import { registerComboImport } from "./charms/combo-import.mjs";
import { registerCooperativeCharm } from "./charms/cooperative.mjs";
import { registerCharmEconomics } from "./charms/economics.mjs";
import { registerCharmCommitment } from "./charms/commitment.mjs";
import { registerEssenceFlow } from "./charms/essence-flow.mjs";
import { registerFormCharms } from "./charms/forms.mjs";
import { registerKeywordGating } from "./charms/keyword-gating.mjs";
import { registerMartialArtsStyle } from "./charms/martial-arts-style.mjs";
import { registerCharmTargetEffect } from "./charms/target-effect.mjs";
import { registerCharmUpgradeTiersSchema, registerCharmUpgradeTiersPipeline } from "./charms/upgrade-tiers.mjs";
import { registerCharmVariableCost } from "./charms/variable-cost.mjs";
import { registerCharmWeaponArtifacts } from "./charms/weapon-artifacts.mjs";
import { registerCharmActivationEffects } from "./charms/activation-effects.mjs";
import { registerCharmEffectsTab } from "./charms/effects-tab.mjs";
import { registerCharmActivationGates } from "./charms/activation-gates.mjs";
import { registerCharmEnhances } from "./charms/enhances.mjs";
import { registerItemLifecyclePaths } from "./documents/item-lifecycle-paths.mjs";
import { registerAttackPipelineBranches } from "./combat/attack-pipeline-branches.mjs";
import { registerRollAttributeAbility } from "./combat/roll-attribute-ability.mjs";
import { registerCombatDocumentPaths } from "./combat/combat-document-paths.mjs";
import { registerActorLifecyclePaths } from "./documents/actor-lifecycle-paths.mjs";
import { registerActorDocumentPaths } from "./documents/actor-document-paths.mjs";
import { registerMassRollBranches } from "./mass/roll-branches.mjs";
import { registerCharmTreeDialogActions } from "./ui/charm-tree-dialog-actions.mjs";

// ── chat-cards ──────────────────────────────────────────────
import { registerChatCardBugfix } from "./chat-cards/bugfix-batch.mjs";
import { registerChatCardPhase2 } from "./chat-cards/card-families.mjs";
import { registerClickAttackSteps } from "./chat-cards/click-attack-steps.mjs";
import { registerClickDamage } from "./chat-cards/click-damage.mjs";
import { registerClickMisc } from "./chat-cards/click-misc.mjs";
import { registerClickSocial } from "./chat-cards/click-social.mjs";
import { registerChatCardPhase3 } from "./chat-cards/notices.mjs";
import { registerChatBugfixes } from "./chat-cards/regressions.mjs";
import { registerChatCardShell } from "./chat-cards/shell.mjs";

// ── combat ──────────────────────────────────────────────────
import { registerAffliction } from "./combat/affliction.mjs";
import { registerCombatType } from "./combat/combat-type.mjs";
import { registerAttackCharmSmoke } from "./combat/attack-charm-smoke.mjs";
import { registerAttackPipelineFocused } from "./combat/attack-pipeline.mjs";
import { registerClinch } from "./combat/clinch.mjs";
import { registerCoordinationTests } from "./combat/coordination.mjs";
import { registerCoverStarmetal } from "./combat/cover-starmetal.mjs";
import { registerDvRefresh } from "./combat/dv-refresh.mjs";
import { registerKnockbackSmoke } from "./combat/knockback-smoke.mjs";
import { registerKnockbackFocused } from "./combat/knockback.mjs";
import { registerMounted } from "./combat/mounted.mjs";
import { registerMultiTick } from "./combat/multi-tick.mjs";
import { registerStuntRewards } from "./combat/stunt-rewards.mjs";

// ── data ────────────────────────────────────────────────────
import { registerAttunement, registerAttunementMotes } from "./data/attunement.mjs";
import { registerCrafting } from "./data/crafting.mjs";
import { registerEffectWrapper } from "./data/effect-wrapper.mjs";
import { registerHearthstone } from "./data/hearthstone.mjs";
import { registerManse } from "./data/manse.mjs";
import { registerMigrationRunner } from "./data/migration-runner.mjs";
import { registerPurchaseMode, registerPurchaseBypass } from "./data/purchase-mode.mjs";
import { registerResourceEconomySmoke } from "./data/resource-economy-smoke.mjs";

// ── mass ────────────────────────────────────────────────────
import { registerMassCombat, registerMassCombatHealth } from "./mass/unit-attacks.mjs";
import { registerMassCombatJoinWar } from "./mass/join-war.mjs";
import { registerMassCombatHesitation } from "./mass/hesitation.mjs";
import { registerMassCombatHeroPhase3, registerMassCombatUnitVsHero } from "./mass/hero-vs-unit.mjs";
import { registerMassCombatPhase4Actions, registerMassCombatPhase4SplitMerge } from "./mass/unit-actions.mjs";
import { registerMassCombatPhase5 } from "./mass/rally-rout.mjs";
import { registerMassCombatPhase6 } from "./mass/exhaustion-signals.mjs";
import { registerMassCombatPhase7 } from "./mass/relay-turns.mjs";
import { registerMassCombatPhase8 } from "./mass/unit-dv.mjs";
import { registerMassCombatPhase9 } from "./mass/chokepoints.mjs";
import { registerMassGuard } from "./mass/mass-guard.mjs";
import { registerRegionBehaviors } from "./mass/region-behaviors.mjs";

// ── sheets ──────────────────────────────────────────────────
import { registerActorSheets } from "./sheets/actor.mjs";
import { registerFairfolkSheet } from "./sheets/fairfolk.mjs";
import { registerItemSheets } from "./sheets/item.mjs";
import { registerSplatRelocation } from "./sheets/splat-relocation.mjs";
import { registerWeaponSheet } from "./sheets/weapon-sheet.mjs";
import { registerCharacterContext } from "./sheets/character-context.mjs";
import { registerCharacterActions } from "./sheets/character-actions.mjs";
import { registerFairfolkActions } from "./sheets/fairfolk-actions.mjs";
import { registerCharmControls } from "./sheets/charm-controls.mjs";
import { registerNpcActions } from "./sheets/npc-actions.mjs";
import { registerItemSheetActions } from "./sheets/item-sheet-actions.mjs";

// ── live ────────────────────────────────────────────────────
import { registerLiveEngine } from "./live/engine.mjs";
import { registerLiveUi } from "./live/ui.mjs";
import { registerLiveRoll } from "./live/roll.mjs";
import { registerLiveCharm } from "./live/charm.mjs";
import { registerLiveAttack } from "./live/attack.mjs";
import { registerLiveUndo } from "./live/undo.mjs";
import { registerLiveThirdExcellency } from "./live/third-excellency.mjs";
import { registerLiveHoming } from "./live/homing.mjs";
import { registerLiveCounterattack } from "./live/counterattack.mjs";
import { registerLiveClinch } from "./live/clinch.mjs";
import { registerLiveClinchActions } from "./live/clinch-actions.mjs";
import { registerLivePostSoak } from "./live/post-soak.mjs";
import { registerLiveNotices } from "./live/notices.mjs";
import { registerLiveDeclarations } from "./live/declarations.mjs";
import { registerLiveMassResults } from "./live/mass-results.mjs";
import { registerLiveSorceryCards } from "./live/sorcery-cards.mjs";
import { registerLiveResist } from "./live/resist.mjs";
import { registerLiveLimitBreak } from "./live/limitbreak.mjs";
import { registerLiveButtonCards } from "./live/buttoncards.mjs";
import { registerLiveSocial } from "./live/social.mjs";
import { registerLiveNpcAttack } from "./live/npc-attack.mjs";
import { registerLiveGmTriggers } from "./live/gm-triggers.mjs";
import { registerLiveArea } from "./live/area.mjs";
import { registerLiveGmPool } from "./live/gmpool.mjs";

// ── social ──────────────────────────────────────────────────
import { registerSocialSmoke } from "./social/attack-smoke.mjs";
import { registerSocialAttackFocused } from "./social/attack.mjs";
import { registerSocialDefense } from "./social/defense.mjs";
import { registerMentalInfluence } from "./social/mental-influence.mjs";

// ── sorcery ─────────────────────────────────────────────────
import { registerCountermagic } from "./sorcery/countermagic.mjs";
import { registerSorceryShapingSmoke } from "./sorcery/shaping-smoke.mjs";
import { registerSorceryShapingFocused } from "./sorcery/shaping.mjs";

// ── splat/alchemical ────────────────────────────────────────
import { registerClarity } from "./splat/alchemical/clarity.mjs";
import { registerOverdrive } from "./splat/alchemical/overdrive.mjs";
import { registerSubmodules } from "./splat/alchemical/submodules.mjs";

// ── splat/dark ──────────────────────────────────────────────
import { registerActOfVillainy } from "./splat/dark/act-of-villainy.mjs";
import { registerHereticalGating } from "./splat/dark/heretical-gating.mjs";
import { registerInfernalUrge } from "./splat/dark/infernal-urge.mjs";
import { registerResonanceVent } from "./splat/dark/resonance-vent.mjs";

// ── splat/lunar ─────────────────────────────────────────────
import { registerCasteAttributes } from "./splat/lunar/caste-attributes.mjs";
import { registerDBT } from "./splat/lunar/dbt.mjs";
import { registerShapeshift } from "./splat/lunar/shapeshift.mjs";
import { registerLunarTell } from "./splat/lunar/tell.mjs";

// ── splat/sidereal ──────────────────────────────────────────
import { registerDestiny } from "./splat/sidereal/destiny.mjs";
import { registerGreaterSigns } from "./splat/sidereal/greater-signs.mjs";
import { registerParadox } from "./splat/sidereal/paradox.mjs";

// ── splat/terrestrial ───────────────────────────────────────
import { registerAnima } from "./splat/terrestrial/anima.mjs";
import { registerTerrestrialBreeding } from "./splat/terrestrial/breeding.mjs";

// ── ui ──────────────────────────────────────────────────────
import { registerAppShells } from "./ui/app-shells.mjs";
import { registerCharmTreeBuilder, registerCharmTreeDialogIntegration, registerCharmTreeDialogFairfolk } from "./ui/charm-tree-dialog.mjs";
import { registerCombatHudSmoke } from "./ui/combat-hud-smoke.mjs";
import { registerComputedStyles } from "./ui/computed-styles.mjs";
import { registerDialogShells } from "./ui/dialog-shells.mjs";
import { registerUiKit } from "./ui/kit.mjs";

// ── virtue ──────────────────────────────────────────────────
import { registerVirtueChanneling } from "./virtue/channeling.mjs";
import { registerEclipseOath } from "./virtue/eclipse-oath.mjs";
import { registerLimitBreak } from "./virtue/limit-break.mjs";
import { registerWillpowerVirtueLimit } from "./virtue/willpower-virtue-limit.mjs";

// NOTE: Anima Powers feature (_swapAnimaPower) relies on the animapowers compendium
// and cannot be exercised via Quench. No batch registered for ex2e.anima-powers.

Hooks.once("quenchReady", async quench => {
  // Every batch below registers through this wrapper so its root suite gets a
  // 15000ms per-test timeout (see _helpers/suite-timeout.mjs for why
  // quench.mocha.timeout() alone is reset on each run). Scoped to our batches
  // only — other modules' Quench batches keep their own defaults.
  // withAppLeakCheck also adds root beforeEach/afterEach hooks that close the
  // applications each test left open (see _helpers/app-leak-check.mjs).
  // sweep() does not clear game.messages: tests delete the chat messages they
  // create with deleteNewMessages (see _helpers/wait.mjs).
  const registerBatch = (key, fn, opts) => {
    // Classic suites need the ephemeralUi setting off; the Live batches manage it themselves.
    const body = key.startsWith("exalted2e.live.") ? fn : withEphemeralOff(fn);
    return quench.registerBatch(key, withSuiteTimeout(withAppLeakCheck(body)), opts);
  };

  // Note: an old patch here replaced ui.notifications.notify with a no-op. It
  // never ran, because ui.notifications does not exist yet when quenchReady
  // fires (the guard silently skipped it), so it is gone. Tests that assert on
  // warn/error stub those methods directly on ui.notifications.

  // "Cannot set properties of null (setting 'hidden')" at ChatLog#postNotification.
  // Cause (Foundry core): a new chat message shows a pop-up card. The private
  // #postNotification waits ~100ms for an animation, then looks the card up again
  // and sets .hidden on it. A test that deletes its message inside that window
  // (deleteNewMessages, sweep) removes the card first, so the lookup is null.
  // Returning false from _shouldShowNotifications makes ChatLog#notify take the
  // normal "unread pip" branch, so #postNotification never runs.
  // Patch the class prototype, so every ChatLog instance (sidebar and popout)
  // is covered, and the instance too. quenchReady may run before ui.chat exists.
  const ChatLogClass = foundry.applications?.sidebar?.tabs?.ChatLog;
  if (ChatLogClass?.prototype) ChatLogClass.prototype._shouldShowNotifications = () => false;
  if (ui.chat) ui.chat._shouldShowNotifications = () => false;
  console.info("exalted2e | quench: chat pop-up patch",
    { class: !!ChatLogClass, instance: !!ui.chat, patched: ui.chat?._shouldShowNotifications?.() === false });

  // Diagnostics for "The Combat X does not exist in combats" (and the same for
  // Actor and other types). The server sends that error back, and Foundry shows
  // it without saying who sent the request. Every database request goes through
  // SocketInterface.dispatch, so wrap it: remember the caller's stack when the
  // request leaves, and print it only when the server rejects the request.
  // Behaviour is unchanged: the original promise is returned as it is.
  const SocketInterface = foundry.helpers?.SocketInterface;
  if (SocketInterface?.dispatch && !SocketInterface.__ex2eWrapped) {
    const original = SocketInterface.dispatch;
    SocketInterface.dispatch = function (eventName, request) {
      const stack = new Error("request sent from").stack;
      const promise = original.call(this, eventName, request);
      promise.catch?.(err => {
        const op = request?.operation ?? {};
        console.error("exalted2e | quench: database request rejected", {
          error: err?.message, eventName,
          type: request?.type, action: request?.action,
          ids: op.ids ?? (op.updates ?? op.data ?? []).map?.(d => d?._id),
          parent: op.parentUuid ?? null,
        }, stack);
      });
      return promise;
    };
    SocketInterface.__ex2eWrapped = true;
  }
  // Waiters for the Quench cleanup (see _helpers/cleanup.mjs). Foundry does not
  // wait for async hooks, so sweep() waits for the ones that write to documents
  // it is about to delete.
  addSettler("beforeSweep", async () => {
    const { settlePendingFluxRuns } = await import("../../module/hooks/actor-lifecycle.mjs");
    await settlePendingFluxRuns();
    // A test may have deleted its own combat (not through sweep): wait for the
    // deleteCombat hooks of that too.
    const { settlePendingClears } = await import("../../module/combat/multi-tick.mjs");
    await settlePendingClears();
    // Creating or updating a permanent charm starts an auto-activation that creates
    // effects on the actor; it must finish before the actor is deleted.
    const { settlePendingItemHooks } = await import("../../module/documents/item.mjs");
    await settlePendingItemHooks();
  });
  addSettler("afterCombatDelete", async () => {
    // The deleteCombat hooks register their runs after a dynamic import: give
    // them a moment to do so before checking.
    await new Promise(r => setTimeout(r, 50));
    const { settlePendingClears } = await import("../../module/combat/multi-tick.mjs");
    await settlePendingClears();
    // Ending a combat can reset the anima of its actors, which starts the flux hook
    // (it deletes or recreates the flux region). That run must be over before the
    // sweep deletes the token, because Foundry deletes a token's attached regions
    // too, and two deletes of one region make the server reject the second.
    const { settlePendingFluxRuns } = await import("../../module/hooks/actor-lifecycle.mjs");
    await settlePendingFluxRuns();
  });

  // Marker: look for this line in the console after a reload. If it is missing,
  // the browser is running an old copy of this file.
  console.info("exalted2e | quench: index loaded, diagnostics r3",
    { requestLog: !!SocketInterface?.__ex2eWrapped, chatPatch: !!ChatLogClass?.prototype });

  // Delete any combats left active from a previous game session before any
  // test runs. A lingering combat causes game.combat.combatant to point at
  // the wrong actor, silently breaking Action-Only and other combat-gated checks.
  // Guard: only purge in the dedicated test world so Quench installed in a
  // play world doesn't wipe the GM's active encounter on every reload.
  if (game.world.id === "exalted2e-test") {
    for (const c of (game.combats?.contents ?? [])) {
      try { await c.delete(); } catch (_) { /* ignore */ }
    }
  }

  registerBatch("exalted2e.combat.knockback",              registerKnockbackFocused,           { displayName: "Combat › Knockback" });
  registerBatch("exalted2e.combat.knockback-smoke",        registerKnockbackSmoke,             { displayName: "Combat › Knockback (smoke)" });
  registerBatch("exalted2e.combat.dv-refresh",             registerDvRefresh,                  { displayName: "Combat › DV refresh" });
  registerBatch("exalted2e.combat.multi-tick",             registerMultiTick,                  { displayName: "Combat › Multi-tick container" });
  registerBatch("exalted2e.sorcery.shaping",               registerSorceryShapingFocused,      { displayName: "Sorcery › Shaping" });
  registerBatch("exalted2e.sorcery.shaping-smoke",         registerSorceryShapingSmoke,        { displayName: "Sorcery › Shaping (smoke)" });
  registerBatch("exalted2e.combat.attack-pipeline",        registerAttackPipelineFocused,      { displayName: "Combat › Attack pipeline" });
  registerBatch("exalted2e.charms.activation",             registerCharmActivation,            { displayName: "Charms › Activation lifecycle" });
  registerBatch("exalted2e.charms.economics",              registerCharmEconomics,             { displayName: "Charms › Economics" });
  registerBatch("exalted2e.charms.commit",                 registerCharmCommitment,            { displayName: "Charms › Commitment" });
  registerBatch("exalted2e.charms.weapon-artifacts",       registerCharmWeaponArtifacts,       { displayName: "Charms › Weapon artifacts" });
  registerBatch("exalted2e.combat.attack-charm-smoke",     registerAttackCharmSmoke,           { displayName: "Combat › Attack + charm (smoke)" });
  registerBatch("exalted2e.social.attack",                 registerSocialAttackFocused,        { displayName: "Social › Attack" });
  registerBatch("exalted2e.social.defense",                registerSocialDefense,              { displayName: "Social › Defense, UMI and scene cleanup" });
  registerBatch("exalted2e.social.attack-smoke",           registerSocialSmoke,                { displayName: "Social › Attack (smoke)" });
  registerBatch("exalted2e.combat.stunt-rewards",          registerStuntRewards,               { displayName: "Combat › Stunt rewards" });
  registerBatch("exalted2e.data.purchase-mode",            registerPurchaseMode,               { displayName: "Data › Purchase mode enforcement" });
  registerBatch("exalted2e.data.attunement",               registerAttunement,                 { displayName: "Data › Attunement and artifact commitment" });
  registerBatch("exalted2e.data.attunement.motes",         registerAttunementMotes,            { displayName: "Data › Attunement motes (Surging Essence Reactor)" });
  registerBatch("exalted2e.splat.alchemical.overdrive",    registerOverdrive,                  { displayName: "Splat · Alchemical › Overdrive pool" });
  registerBatch("exalted2e.data.resource-economy-smoke",   registerResourceEconomySmoke,       { displayName: "Data › Resource economy (smoke)" });
  registerBatch("exalted2e.data.effect-wrapper",           registerEffectWrapper,              { displayName: "Data › Effect-wrapper compendium" });
  registerBatch("exalted2e.ui.combat-hud-smoke",           registerCombatHudSmoke,             { displayName: "UI › Combat HUD (smoke)" });
  registerBatch("exalted2e.splat.lunar.caste-attributes",  registerCasteAttributes,            { displayName: "Splat · Lunar › Caste attributes" });
  registerBatch("exalted2e.splat.lunar.shapeshift",        registerShapeshift,                 { displayName: "Splat · Lunar › Shapeshift" });
  registerBatch("exalted2e.splat.lunar.dbt",               registerDBT,                        { displayName: "Splat · Lunar › Deadly Beastman Transformation" });
  registerBatch("exalted2e.splat.lunar.tell",              registerLunarTell,                  { displayName: "Splat · Lunar › Lunar Tell" });
  registerBatch("exalted2e.splat.alchemical.clarity",      registerClarity,                    { displayName: "Splat · Alchemical › Clarity and modules" });
  registerBatch("exalted2e.splat.alchemical.submodules",   registerSubmodules,                 { displayName: "Splat · Alchemical › Submodules" });
  registerBatch("exalted2e.splat.terrestrial.breeding",    registerTerrestrialBreeding,        { displayName: "Splat · Terrestrial › Breeding" });
  registerBatch("exalted2e.virtue.limit-break",            registerLimitBreak,                 { displayName: "Virtue › Limit Break automation" });
  registerBatch("exalted2e.splat.terrestrial.anima",       registerAnima,                      { displayName: "Splat · Terrestrial › Anima banner" });
  registerBatch("exalted2e.splat.dark.act-of-villainy",    registerActOfVillainy,              { displayName: "Splat · Dark › Act of Villainy roll" });
  registerBatch("exalted2e.splat.dark.infernal-urge",      registerInfernalUrge,               { displayName: "Splat · Dark › Infernal Urge" });
  registerBatch("exalted2e.virtue.eclipse-oath",           registerEclipseOath,                { displayName: "Virtue › Eclipse oath-binding" });
  registerBatch("exalted2e.chat-cards.regressions",        registerChatBugfixes,               { displayName: "Chat cards › Regressions" });
  registerBatch("exalted2e.splat.sidereal.paradox",        registerParadox,                    { displayName: "Splat · Sidereal › Paradox track" });
  registerBatch("exalted2e.splat.sidereal.destiny",        registerDestiny,                    { displayName: "Splat · Sidereal › Destiny" });
  registerBatch("exalted2e.splat.dark.heretical-gating",   registerHereticalGating,            { displayName: "Splat · Dark › Heretical charm gating" });
  registerBatch("exalted2e.splat.dark.resonance-vent",     registerResonanceVent,              { displayName: "Splat · Dark › Resonance vent roll" });
  registerBatch("exalted2e.splat.sidereal.greater-signs",  registerGreaterSigns,               { displayName: "Splat · Sidereal › Greater Signs" });
  registerBatch("exalted2e.charms.cooperative",            registerCooperativeCharm,           { displayName: "Charms › Cooperative charms" });
  registerBatch("exalted2e.charms.target-effect",          registerCharmTargetEffect,          { displayName: "Charms › Target effect (onHit)" });
  registerBatch("exalted2e.charms.variable-cost",          registerCharmVariableCost,          { displayName: "Charms › Variable mote cost" });
  registerBatch("exalted2e.data.hearthstone",              registerHearthstone,                { displayName: "Data › Hearthstone socketing" });
  registerBatch("exalted2e.charms.martial-arts-style",     registerMartialArtsStyle,           { displayName: "Charms › Martial Arts style and gates" });
  registerBatch("exalted2e.virtue.channeling",             registerVirtueChanneling,           { displayName: "Virtue › Channeling (WP and virtue spend)" });
  registerBatch("exalted2e.charms.keyword-gating",         registerKeywordGating,              { displayName: "Charms › Keyword gating (Native, Action-Only)" });
  registerBatch("exalted2e.combat.cover-starmetal",        registerCoverStarmetal,             { displayName: "Combat › Cover DV and Starmetal penalty" });
  registerBatch("exalted2e.charms.combo-import",           registerComboImport,                { displayName: "Charms › Combo import and name remap" });
  registerBatch("exalted2e.charms.forms",                  registerFormCharms,                 { displayName: "Charms › Form charms" });
  registerBatch("exalted2e.virtue.willpower-virtue-limit", registerWillpowerVirtueLimit,       { displayName: "Virtue › Willpower, virtue and limit" });
  registerBatch("exalted2e.social.mental-influence",       registerMentalInfluence,            { displayName: "Social › Mental influence keywords" });
  registerBatch("exalted2e.combat.coordination",           registerCoordinationTests,          { displayName: "Combat › Coordinated attack expiry" });
  registerBatch("exalted2e.sorcery.countermagic",          registerCountermagic,               { displayName: "Sorcery › Countermagic" });
  registerBatch("exalted2e.charms.essence-flow",           registerEssenceFlow,                { displayName: "Charms › Essence Flow cap detection" });
  registerBatch("exalted2e.data.purchase-mode.bypass",     registerPurchaseBypass,             { displayName: "Data › Purchase mode ST bypass" });
  registerBatch("exalted2e.data.crafting",                 registerCrafting,                   { displayName: "Data › Crafting roll" });
  registerBatch("exalted2e.data.manse",                    registerManse,                      { displayName: "Data › Manse item" });
  registerBatch("exalted2e.charms.upgrade-tiers.schema",   registerCharmUpgradeTiersSchema,    { displayName: "Charms › Upgrade tiers: schema and gates" });
  registerBatch("exalted2e.charms.upgrade-tiers.pipeline", registerCharmUpgradeTiersPipeline,  { displayName: "Charms › Upgrade tiers: activation pipeline" });
  registerBatch("exalted2e.ui.charm-tree-dialog.builder",  registerCharmTreeBuilder,           { displayName: "UI › Charm tree builder (unit)" });
  registerBatch("exalted2e.ui.charm-tree-dialog.dialog",   registerCharmTreeDialogIntegration, { displayName: "UI › Charm tree dialog" });
  registerBatch("exalted2e.ui.charm-tree-dialog.fairfolk", registerCharmTreeDialogFairfolk,    { displayName: "UI › Charm tree dialog, Fair Folk" });
  registerBatch("exalted2e.combat.clinch",                 registerClinch,                     { displayName: "Combat › Clinch and grapple" });
  registerBatch("exalted2e.combat.mounted",                registerMounted,                    { displayName: "Combat › Mounted (Ride cap)" });
  registerBatch("exalted2e.combat.combat-type",            registerCombatType,                 { displayName: "Combat › Encounter type" });
  registerBatch("exalted2e.combat.affliction",             registerAffliction,                 { displayName: "Combat › Poison and disease afflictions" });
  registerBatch("exalted2e.mass.unit-attacks",              registerMassCombat,                      { displayName: "Mass combat › Unit attacks" });
  registerBatch("exalted2e.mass.unit-attacks.health",       registerMassCombatHealth,                { displayName: "Mass combat › Health track cycling" });
  registerBatch("exalted2e.mass.join-war",                  registerMassCombatJoinWar,               { displayName: "Mass combat › Join War dialog (smoke)" });
  registerBatch("exalted2e.mass.hesitation",                registerMassCombatHesitation,            { displayName: "Mass combat › Hesitation on rout failure" });
  registerBatch("exalted2e.mass.hero-vs-unit.hero-attacks", registerMassCombatHeroPhase3,            { displayName: "Mass combat › Hero attacks unit" });
  registerBatch("exalted2e.mass.hero-vs-unit.unit-attacks", registerMassCombatUnitVsHero,            { displayName: "Mass combat › Unit attacks hero" });
  registerBatch("exalted2e.mass.unit-actions",              registerMassCombatPhase4Actions,         { displayName: "Mass combat › Unit actions" });
  registerBatch("exalted2e.mass.unit-actions.split-merge",  registerMassCombatPhase4SplitMerge,      { displayName: "Mass combat › Split and merge" });
  registerBatch("exalted2e.mass.rally-rout",                registerMassCombatPhase5,                { displayName: "Mass combat › Rally, rout and token status" });
  registerBatch("exalted2e.mass.exhaustion-signals",        registerMassCombatPhase6,                { displayName: "Mass combat › Exhaustion and signal units" });
  registerBatch("exalted2e.mass.relay-turns",               registerMassCombatPhase7,                { displayName: "Mass combat › Turn action and relay pool" });
  registerBatch("exalted2e.mass.unit-dv",                   registerMassCombatPhase8,                { displayName: "Mass combat › Guard DV bonus and unit DV" });
  registerBatch("exalted2e.mass.chokepoints",               registerMassCombatPhase9,                { displayName: "Mass combat › Chokepoints" });
  registerBatch("exalted2e.mass.mass-guard",               registerMassGuard,                  { displayName: "Mass combat › Guard (multi-actor)" });
  registerBatch("exalted2e.mass.region-behaviors",         registerRegionBehaviors,            { displayName: "Mass combat › Region behaviors (hazard, terrain)" });
  registerBatch("exalted2e.sheets.item",                   registerItemSheets,                 { displayName: "Sheets › Item sheets (render, round-trip)" });
  registerBatch("exalted2e.sheets.actor",                  registerActorSheets,                { displayName: "Sheets › Actor sheets (render, round-trip)" });
  registerBatch("exalted2e.sheets.fairfolk",               registerFairfolkSheet,              { displayName: "Sheets › Fair Folk sheet" });
  registerBatch("exalted2e.sheets.splat-relocation",       registerSplatRelocation,            { displayName: "Sheets › Splat fields relocation" });
  registerBatch("exalted2e.sheets.character-context",      registerCharacterContext,           { displayName: "Sheets › Character sheet context" });
  registerBatch("exalted2e.sheets.character-actions",      registerCharacterActions,           { displayName: "Sheets › Character sheet interactions" });
  registerBatch("exalted2e.sheets.fairfolk-actions",       registerFairfolkActions,            { displayName: "Sheets › Fair Folk sheet context and clicks" });
  registerBatch("exalted2e.sheets.charm-controls",        registerCharmControls,              { displayName: "Sheets › Charm row controls (icons, states, chip)" });
  registerBatch("exalted2e.sheets.npc-actions",            registerNpcActions,                 { displayName: "Sheets › NPC sheet context and clicks" });
  registerBatch("exalted2e.sheets.item-sheet-actions",     registerItemSheetActions,           { displayName: "Sheets › Charm and generic item sheet drops" });
  registerBatch("exalted2e.chat-cards.shell",              registerChatCardShell,              { displayName: "Chat cards › Shell" });
  registerBatch("exalted2e.chat-cards.card-families",      registerChatCardPhase2,             { displayName: "Chat cards › Card families" });
  registerBatch("exalted2e.chat-cards.bugfix-batch",       registerChatCardBugfix,             { displayName: "Chat cards › Bug-fix batch (aggregator)" });
  registerBatch("exalted2e.chat-cards.notices",            registerChatCardPhase3,             { displayName: "Chat cards › Notices" });
  registerBatch("exalted2e.chat-cards.click-attack-steps", registerClickAttackSteps,           { displayName: "Chat cards › Click handlers: attack steps" });
  registerBatch("exalted2e.chat-cards.click-damage",       registerClickDamage,                { displayName: "Chat cards › Click handlers: damage and area" });
  registerBatch("exalted2e.chat-cards.click-social",       registerClickSocial,                { displayName: "Chat cards › Click handlers: social attack" });
  registerBatch("exalted2e.chat-cards.click-misc",         registerClickMisc,                  { displayName: "Chat cards › Click handlers: villainy, GM pool, flurry" });
  registerBatch("exalted2e.ui.dialog-shells",              registerDialogShells,               { displayName: "UI › Dialog shells" });
  registerBatch("exalted2e.ui.kit",                         registerUiKit,                      { displayName: "UI › Shared kit" });
  registerBatch("exalted2e.ui.app-shells",                 registerAppShells,                  { displayName: "UI › App shells" });
  registerBatch("exalted2e.data.migration-runner",         registerMigrationRunner,            { displayName: "Data › Migration runner (smoke)" });
  registerBatch("exalted2e.ui.computed-styles",            registerComputedStyles,             { displayName: "UI › Computed styles (token resolution)" });
  registerBatch("exalted2e.charms.activation-gates",       registerCharmActivationGates,       { displayName: "Charms › Activation gates" });
  registerBatch("exalted2e.charms.activation-effects",     registerCharmActivationEffects,     { displayName: "Charms › Activation side effects" });
  registerBatch("exalted2e.charms.enhances",               registerCharmEnhances,              { displayName: "Charms › Enhancing permanent charms" });
  registerBatch("exalted2e.charms.effects-tab",            registerCharmEffectsTab,            { displayName: "Charms › Effects tab UI" });
  registerBatch("exalted2e.sheets.weapon-sheet",           registerWeaponSheet,                { displayName: "Sheets › Weapon sheet tabs and chips" });
  registerBatch("exalted2e.live.engine",                   registerLiveEngine,                 { displayName: "Live › Engine" });
  registerBatch("exalted2e.live.ui",                       registerLiveUi,                     { displayName: "Live › UI shell" });
  registerBatch("exalted2e.live.roll",                     registerLiveRoll,                   { displayName: "Live › Plain rolls" });
  registerBatch("exalted2e.live.charm",                    registerLiveCharm,                  { displayName: "Live › Charm activation" });
  registerBatch("exalted2e.live.attack",                   registerLiveAttack,                 { displayName: "Live › Attack flow" });
  registerBatch("exalted2e.live.undo",                     registerLiveUndo,                   { displayName: "Live › Undo and disconnect" });
  registerBatch("exalted2e.live.third",                    registerLiveThirdExcellency,        { displayName: "Live › Third Excellency" });
  registerBatch("exalted2e.live.homing",                   registerLiveHoming,                 { displayName: "Live › Homing re-attack" });
  registerBatch("exalted2e.live.counter",                  registerLiveCounterattack,          { displayName: "Live › Counterattack" });
  registerBatch("exalted2e.live.clinch",                   registerLiveClinch,                 { displayName: "Live › Clinch" });
  registerBatch("exalted2e.live.clinchact",                registerLiveClinchActions,          { displayName: "Live › Clinch sub-actions" });
  registerBatch("exalted2e.live.postsoak",                registerLivePostSoak,               { displayName: "Live › Post-soak mote spend" });
  registerBatch("exalted2e.live.notice",                  registerLiveNotices,                { displayName: "Live › Notice cards" });
  registerBatch("exalted2e.live.decl",                    registerLiveDeclarations,           { displayName: "Live › Declaration cards" });
  registerBatch("exalted2e.live.mass",                    registerLiveMassResults,            { displayName: "Live › Mass combat results" });
  registerBatch("exalted2e.live.sorc",                    registerLiveSorceryCards,           { displayName: "Live › Sorcery cards" });
  registerBatch("exalted2e.live.resist",                  registerLiveResist,                 { displayName: "Live › Resist prompts" });
  registerBatch("exalted2e.live.limit",                   registerLiveLimitBreak,             { displayName: "Live › Limit Break and Act of Villainy prompts" });
  registerBatch("exalted2e.live.btn",                     registerLiveButtonCards,            { displayName: "Live › Button card prompts (flux, gremlin, flurry)" });
  registerBatch("exalted2e.live.social",                  registerLiveSocial,                 { displayName: "Live › Social attacks" });
  registerBatch("exalted2e.live.npcatk",                  registerLiveNpcAttack,              { displayName: "Live › NPC quick attack and Oath botch toasts" });
  registerBatch("exalted2e.live.gmtrig",                  registerLiveGmTriggers,             { displayName: "Live › GM prompts" });
  registerBatch("exalted2e.live.area",                    registerLiveArea,                   { displayName: "Live › Area attacks" });
  registerBatch("exalted2e.live.gmpool",                  registerLiveGmPool,                 { displayName: "Live › GM roll pool" });
  registerBatch("exalted2e.documents.item-lifecycle",      registerItemLifecyclePaths,         { displayName: "Documents › Item lifecycle paths" });
  registerBatch("exalted2e.combat.attack-pipeline.branches", registerAttackPipelineBranches, { displayName: "Combat › Attack pipeline branches" });
  registerBatch("exalted2e.combat.roll-attribute-ability", registerRollAttributeAbility, { displayName: "Combat › Attribute + ability roll branches" });
  registerBatch("exalted2e.combat.combat-document-paths", registerCombatDocumentPaths, { displayName: "Combat › Combat document paths" });
  registerBatch("exalted2e.documents.actor-lifecycle", registerActorLifecyclePaths, { displayName: "Documents › Actor lifecycle hooks" });
  registerBatch("exalted2e.documents.actor-paths", registerActorDocumentPaths, { displayName: "Documents › Actor document paths" });
  registerBatch("exalted2e.mass.roll-branches", registerMassRollBranches, { displayName: "Mass combat › Roll branches" });
  registerBatch("exalted2e.ui.charm-tree-dialog.actions", registerCharmTreeDialogActions, { displayName: "UI › Charm tree dialog actions" });

});
