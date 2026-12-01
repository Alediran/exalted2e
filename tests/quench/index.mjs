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
import { withMessageCleanup } from "./_helpers/message-cleanup.mjs";
import { withAppLeakCheck } from "./_helpers/app-leak-check.mjs";
import { addSettler } from "./_helpers/cleanup.mjs";

// ── charms ──────────────────────────────────────────────────
import { registerCharmActivation } from "./charms/charm-activation.mjs";
import { registerCharmEconomics } from "./charms/charm-economics.mjs";
import { registerCharmTargetEffect } from "./charms/charm-target-effect.mjs";
import { registerCharmUpgradeTiersSchema, registerCharmUpgradeTiersPipeline } from "./charms/charm-upgrade-tiers.mjs";
import { registerCharmVariableCost } from "./charms/charm-variable-cost.mjs";
import { registerCharmWeaponArtifacts } from "./charms/charm-weapon-artifacts.mjs";
import { registerComboImport } from "./charms/combo-import.mjs";
import { registerCooperativeCharm } from "./charms/cooperative-charm.mjs";
import { registerEssenceFlow } from "./charms/essence-flow.mjs";
import { registerFormCharms } from "./charms/form-charms.mjs";
import { registerKeywordGating } from "./charms/keyword-gating.mjs";
import { registerMartialArtsStyle } from "./charms/martial-arts-style.mjs";

// ── chat-cards ──────────────────────────────────────────────
import { registerChatCardBugfix } from "./chat-cards/bugfix-batch.mjs";
import { registerChatCardPhase2 } from "./chat-cards/families.mjs";
import { registerChatCardPhase3 } from "./chat-cards/notices.mjs";
import { registerChatBugfixes } from "./chat-cards/phase0.mjs";
import { registerChatCardShell } from "./chat-cards/shell.mjs";

// ── combat ──────────────────────────────────────────────────
import { registerAffliction } from "./combat/affliction.mjs";
import { registerAttackCharmSmoke } from "./combat/attack-charm-smoke.mjs";
import { registerAttackPipelineFocused } from "./combat/attack-pipeline-focused.mjs";
import { registerClinch } from "./combat/clinch.mjs";
import { registerCombatHudSmoke } from "./combat/combat-hud-smoke.mjs";
import { registerCoordinationTests } from "./combat/coordination.mjs";
import { registerCoverStarmetal } from "./combat/cover-starmetal.mjs";
import { registerDvRefresh } from "./combat/dv-refresh.mjs";
import { registerKnockbackFocused } from "./combat/knockback-focused.mjs";
import { registerKnockbackSmoke } from "./combat/knockback-smoke.mjs";
import { registerMounted } from "./combat/mounted.mjs";
import { registerMultiTick } from "./combat/multi-tick.mjs";
import { registerStuntRewards } from "./combat/stunt-rewards.mjs";

// ── data ────────────────────────────────────────────────────
import { registerAttunement, registerAttunementMotes } from "./data/attunement.mjs";
import { registerCrafting } from "./data/crafting-roll.mjs";
import { registerEffectWrapper } from "./data/effect-wrapper.mjs";
import { registerHearthstone } from "./data/hearthstone.mjs";
import { registerManse } from "./data/manse-item.mjs";
import { registerMigrationRunner } from "./data/migration-runner.mjs";
import { registerPurchaseMode, registerPurchaseBypass } from "./data/purchase-mode.mjs";
import { registerResourceEconomySmoke } from "./data/resource-economy-smoke.mjs";

// ── mass ────────────────────────────────────────────────────
import { registerMassCombat, registerMassCombatCCR, registerMassCombatHealth, registerMassCombatJoinWar, registerMassCombatHesitation, registerMassCombatHeroPhase3, registerMassCombatUnitVsHero, registerMassCombatPhase4Actions, registerMassCombatPhase4SplitMerge, registerMassCombatPhase5, registerMassCombatPhase6, registerMassCombatPhase7, registerMassCombatPhase8, registerMassCombatPhase9 } from "./mass/mass-combat.mjs";
import { registerMassGuard } from "./mass/mass-guard.mjs";
import { registerRegionBehaviors } from "./mass/region-behaviors.mjs";

// ── sheets ──────────────────────────────────────────────────
import { registerActorSheets } from "./sheets/actor-sheets.mjs";
import { registerAppShells } from "./sheets/app-shells.mjs";
import { registerCharmTreeBuilder, registerCharmTreeDialogIntegration, registerCharmTreeDialogFairfolk } from "./sheets/charm-tree-dialog.mjs";
import { registerComputedStyles } from "./sheets/computed-styles.mjs";
import { registerDialogShells } from "./sheets/dialog-shells.mjs";
import { registerFairfolkSheet } from "./sheets/fairfolk-sheet.mjs";
import { registerItemSheets } from "./sheets/item-sheets.mjs";
import { registerSplatRelocation } from "./sheets/splat-relocation.mjs";

// ── social ──────────────────────────────────────────────────
import { registerMentalInfluence } from "./social/mental-influence.mjs";
import { registerSocialAttackFocused } from "./social/social-attack-focused.mjs";
import { registerSocialDefense } from "./social/social-defense.mjs";
import { registerSocialSmoke } from "./social/social-smoke.mjs";

// ── sorcery ─────────────────────────────────────────────────
import { registerCountermagic } from "./sorcery/countermagic.mjs";
import { registerSorceryShapingFocused } from "./sorcery/sorcery-shaping-focused.mjs";
import { registerSorceryShapingSmoke } from "./sorcery/sorcery-shaping-smoke.mjs";

// ── splat ───────────────────────────────────────────────────
import { registerActOfVillainy } from "./splat/act-of-villainy.mjs";
import { registerAnima } from "./splat/anima.mjs";
import { registerCasteAttributes } from "./splat/caste-attributes.mjs";
import { registerClarity } from "./splat/clarity.mjs";
import { registerDBT } from "./splat/dbt.mjs";
import { registerDestiny } from "./splat/destiny.mjs";
import { registerGreaterSigns } from "./splat/greater-signs.mjs";
import { registerHereticalGating } from "./splat/heretical-gating.mjs";
import { registerInfernalUrge } from "./splat/infernal-urge.mjs";
import { registerLunarTell } from "./splat/lunar-tell.mjs";
import { registerOverdrive } from "./splat/overdrive.mjs";
import { registerParadox } from "./splat/paradox.mjs";
import { registerResonanceVent } from "./splat/resonance-vent.mjs";
import { registerShapeshift } from "./splat/shapeshift.mjs";
import { registerSubmodules } from "./splat/submodules.mjs";
import { registerTerrestrialBreeding } from "./splat/terrestrial-breeding.mjs";

// ── virtue ──────────────────────────────────────────────────
import { registerEclipseOath } from "./virtue/eclipse-oath.mjs";
import { registerLimitBreak } from "./virtue/limit-break.mjs";
import { registerVirtueChanneling } from "./virtue/virtue-channeling.mjs";
import { registerWillpowerVirtueLimit } from "./virtue/willpower-virtue-limit.mjs";

// NOTE: Anima Powers feature (_swapAnimaPower) relies on the animapowers compendium
// and cannot be exercised via Quench. No batch registered for ex2e.anima-powers.

Hooks.once("quenchReady", async quench => {
  // Every batch below registers through this wrapper so its root suite gets a
  // 15000ms per-test timeout (see _helpers/suite-timeout.mjs for why
  // quench.mocha.timeout() alone is reset on each run). Scoped to our batches
  // only — other modules' Quench batches keep their own defaults.
  // withMessageCleanup also adds root beforeEach/afterEach hooks that delete the
  // chat messages each test created (sweep() does not clear game.messages).
  const registerBatch = (key, fn, opts) => quench.registerBatch(key, withSuiteTimeout(withMessageCleanup(withAppLeakCheck(fn))), opts);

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

  registerBatch("exalted2e.knockback.focused",        registerKnockbackFocused,       { displayName: "Knockback (focused)" });
  registerBatch("exalted2e.knockback.smoke",          registerKnockbackSmoke,         { displayName: "Knockback (smoke)" });
  registerBatch("exalted2e.dv-refresh",               registerDvRefresh,              { displayName: "DV refresh" });
  registerBatch("exalted2e.multi-tick",               registerMultiTick,              { displayName: "Multi-tick container" });
  registerBatch("exalted2e.sorcery.focused",          registerSorceryShapingFocused,  { displayName: "Sorcery shaping (focused)" });
  registerBatch("exalted2e.sorcery.smoke",            registerSorceryShapingSmoke,    { displayName: "Sorcery shaping (smoke)" });
  registerBatch("exalted2e.attack.focused",           registerAttackPipelineFocused,  { displayName: "Attack pipeline (focused)" });
  registerBatch("exalted2e.charm.activation",         registerCharmActivation,        { displayName: "Charm activation lifecycle" });
  registerBatch("exalted2e.charm-economics",          registerCharmEconomics,         { displayName: "Charm economics" });
  registerBatch("exalted2e.charm.weapon-artifacts",   registerCharmWeaponArtifacts,   { displayName: "Charm weapon artifacts" });
  registerBatch("exalted2e.attack-charm.smoke",       registerAttackCharmSmoke,       { displayName: "Attack + charm (smoke)" });
  registerBatch("exalted2e.social.focused",           registerSocialAttackFocused,    { displayName: "Social attack (focused)" });
  registerBatch("exalted2e.social.defense",           registerSocialDefense,          { displayName: "Social defense + UMI + scene cleanup" });
  registerBatch("exalted2e.social.smoke",             registerSocialSmoke,            { displayName: "Social attack (smoke)" });
  registerBatch("exalted2e.stunt.rewards",            registerStuntRewards,           { displayName: "Stunt rewards" });
  registerBatch("exalted2e.purchase.mode",            registerPurchaseMode,           { displayName: "Purchase mode enforcement" });
  registerBatch("exalted2e.attunement",               registerAttunement,             { displayName: "Attunement / artifact commitment" });
  registerBatch("exalted2e.attunement-motes",         registerAttunementMotes,        { displayName: "Attunement motes (Surging Essence Reactor)" });
  registerBatch("exalted2e.overdrive",                registerOverdrive,              { displayName: "Overdrive pool" });
  registerBatch("exalted2e.resource-economy.smoke",   registerResourceEconomySmoke,   { displayName: "Resource economy (smoke)" });
  registerBatch("exalted2e.effect-wrapper",           registerEffectWrapper,          { displayName: "Effect-wrapper compendium" });
  registerBatch("exalted2e.combat-hud.smoke",         registerCombatHudSmoke,         { displayName: "Combat HUD (smoke)" });
  registerBatch("exalted2e.caste-attributes",        registerCasteAttributes,        { displayName: "Caste attributes" });
  registerBatch("exalted2e.shapeshift",              registerShapeshift,             { displayName: "Lunar shapeshift" });
  registerBatch("exalted2e.dbt",                     registerDBT,                    { displayName: "Deadly Beastman Transformation" });
  registerBatch("exalted2e.lunar-tell",              registerLunarTell,              { displayName: "Lunar Tell trait" });
  registerBatch("exalted2e.clarity",                 registerClarity,                { displayName: "Alchemical Clarity & Modules" });
  registerBatch("exalted2e.submodules",              registerSubmodules,             { displayName: "Alchemical submodules" });
  registerBatch("exalted2e.terrestrial-breeding",    registerTerrestrialBreeding,    { displayName: "Terrestrial Breeding" });
  registerBatch("exalted2e.limit-break",             registerLimitBreak,             { displayName: "Limit Break automation" });
  registerBatch("exalted2e.anima",                   registerAnima,                  { displayName: "Anima Banner system" });
  registerBatch("exalted2e.act-of-villainy",         registerActOfVillainy,          { displayName: "Act of Villainy roll" });
  registerBatch("exalted2e.infernal-urge",           registerInfernalUrge,           { displayName: "Infernal Urge trait" });
  registerBatch("exalted2e.eclipse-oath",             registerEclipseOath,             { displayName: "Solar Eclipse oath-binding" });
  registerBatch("exalted2e.chat-bugfixes",            registerChatBugfixes,            { displayName: "Chat card bug fixes (Phase 0)" });
  registerBatch("exalted2e.paradox",                 registerParadox,                 { displayName: "Sidereal Paradox track" });
  registerBatch("exalted2e.destiny",                 registerDestiny,                 { displayName: "Sidereal Destiny creation" });
  registerBatch("exalted2e.heretical-gating",        registerHereticalGating,         { displayName: "Infernal Heretical charm gating" });
  registerBatch("exalted2e.resonance-vent",           registerResonanceVent,           { displayName: "Abyssal Resonance vent roll" });
  registerBatch("exalted2e.greater-signs",            registerGreaterSigns,            { displayName: "Sidereal Greater Signs" });
  registerBatch("exalted2e.cooperative-charm",        registerCooperativeCharm,        { displayName: "DB Charm cooperation" });
  registerBatch("exalted2e.charm.target-effect",      registerCharmTargetEffect,       { displayName: "Charm target effect (onHit)" });
  registerBatch("exalted2e.charm.variable-cost",      registerCharmVariableCost,       { displayName: "Charm variable mote cost" });
  registerBatch("exalted2e.hearthstone",              registerHearthstone,             { displayName: "Hearthstone socketing" });
  registerBatch("exalted2e.martial-arts-style",       registerMartialArtsStyle,        { displayName: "Martial Arts style — auto-add + MA gates" });
  registerBatch("exalted2e.virtue-channeling",         registerVirtueChanneling,         { displayName: "Virtue channeling (WP / virtue spend)" });
  registerBatch("exalted2e.keyword-gating",            registerKeywordGating,             { displayName: "Keyword gating (Native + Action-Only)" });
  registerBatch("exalted2e.cover-starmetal",           registerCoverStarmetal,            { displayName: "Cover DV bonuses + Starmetal attack penalty" });
  registerBatch("exalted2e.combo-import",              registerComboImport,               { displayName: "Combo import / name-remap" });
  registerBatch("exalted2e.form-charms",               registerFormCharms,                { displayName: "Form-type charm handling" });
  registerBatch("exalted2e.willpower-virtue-limit",    registerWillpowerVirtueLimit,       { displayName: "WP / Virtue / Limit automation" });
  registerBatch("exalted2e.mental-influence",          registerMentalInfluence,             { displayName: "Mental influence keywords" });
  registerBatch("exalted2e.coordination",              registerCoordinationTests,           { displayName: "Coordinated attack AE expiry" });
  registerBatch("exalted2e.countermagic",              registerCountermagic,                { displayName: "Countermagic resolution" });
  registerBatch("exalted2e.essence-flow",             registerEssenceFlow,                 { displayName: "Essence Flow — RollDialog cap detection" });
  registerBatch("exalted2e.purchase-bypass",          registerPurchaseBypass,              { displayName: "Purchase mode — ST bypass button" });
  registerBatch("exalted2e.crafting",                  registerCrafting,                    { displayName: "Crafting roll resolver" });
  registerBatch("exalted2e.manse",                     registerManse,                       { displayName: "Manse item — data layer" });
  registerBatch("exalted2e.mass-combat",               registerMassCombat,                  { displayName: "Mass combat roll engine" });
  registerBatch("exalted2e.masscombat.phase2.ccr",         registerMassCombatCCR,         { displayName: "EX2E: Mass Combat Phase 2 — CCR bonus integration" });
  registerBatch("exalted2e.masscombat.phase2.health",      registerMassCombatHealth,      { displayName: "EX2E: Mass Combat Phase 2 — health track cycling" });
  registerBatch("exalted2e.masscombat.phase2.joinwar",     registerMassCombatJoinWar,     { displayName: "EX2E: Mass Combat Phase 2 — Join War Dialog smoke" });
  registerBatch("exalted2e.masscombat.phase2.hesitation",  registerMassCombatHesitation,  { displayName: "EX2E: Mass Combat Phase 2 — Hesitation flag on rout failure" });
  registerBatch("exalted2e.masscombat.phase3.hero-attacks", registerMassCombatHeroPhase3,   { displayName: "EX2E: Mass Combat Phase 3 — Hero attacks unit" });
  registerBatch("exalted2e.masscombat.phase3.unit-attacks", registerMassCombatUnitVsHero,   { displayName: "EX2E: Mass Combat Phase 3 — Unit attacks hero" });
  registerBatch("exalted2e.masscombat.phase4.actions",      registerMassCombatPhase4Actions,    { displayName: "EX2E: Mass Combat Phase 4 — Unit Actions" });
  registerBatch("exalted2e.masscombat.phase4.splitmerg",    registerMassCombatPhase4SplitMerge, { displayName: "EX2E: Mass Combat Phase 4 — Split & Merge" });
  registerBatch("exalted2e.masscombat.phase5", registerMassCombatPhase5, { displayName: "EX2E: Mass Combat Phase 5 — Rally, Routing & Token Status" });
  registerBatch("exalted2e.masscombat.phase6", registerMassCombatPhase6, { displayName: "EX2E: Mass Combat Phase 6 — Exhaustion & Signal Units" });
  registerBatch("exalted2e.masscombat.phase7", registerMassCombatPhase7, { displayName: "EX2E: Mass Combat Phase 7 — Turn Action & Relay Command Pool" });
  registerBatch("exalted2e.masscombat.phase8", registerMassCombatPhase8, { displayName: "EX2E: Mass Combat Phase 8 — Guard DV Bonus & Unit DV Pipeline" });
  registerBatch("exalted2e.masscombat.phase9", registerMassCombatPhase9, { displayName: "EX2E: Mass Combat Phase 9 — Chokepoints" });
  registerBatch("exalted2e.charms.upgradetiers.schema", registerCharmUpgradeTiersSchema, { displayName: "EX2E: Charm Upgrade Tiers — Schema & Gate Logic" });
  registerBatch("exalted2e.charms.upgradetiers.pipeline", registerCharmUpgradeTiersPipeline, { displayName: "EX2E: Charm Upgrade Tiers — Activation Pipeline" });
  registerBatch("exalted2e.charmTree.builder",               registerCharmTreeBuilder,             { displayName: "EX2E: Charm Tree Builder — unit tests" });
  registerBatch("exalted2e.charmTree.dialog",                registerCharmTreeDialogIntegration,   { displayName: "EX2E: Charm Tree Dialog — integration" });
  registerBatch("exalted2e.charmTree.fairfolk",              registerCharmTreeDialogFairfolk,      { displayName: "EX2E: Charm Tree Dialog — Fair Folk support" });
  registerBatch("exalted2e.clinch",       registerClinch,       { displayName: "Clinch / Grapple mechanics" });
  registerBatch("exalted2e.mounted",      registerMounted,      { displayName: "Mounted combat — Ride cap" });
  registerBatch("exalted2e.affliction",   registerAffliction,   { displayName: "Poison/Disease afflictions" });
  registerBatch("exalted2e.mass-guard",   registerMassGuard,   { displayName: "Mass Guard (multi-actor)" });
  registerBatch("exalted2e.region-behaviors", registerRegionBehaviors, { displayName: "Region behaviors (hazard/terrain)" });
  registerBatch("exalted2e.item-sheets",      registerItemSheets,      { displayName: "Item sheets (render + round-trip)" });
  registerBatch("exalted2e.actor-sheets",     registerActorSheets,     { displayName: "Actor sheets (render + round-trip)" });
  registerBatch("exalted2e.fairfolk.sheet",   registerFairfolkSheet,   { displayName: "Fair Folk sheet — caste assignment + render" });
  registerBatch("exalted2e.splat-relocation", registerSplatRelocation, { displayName: "Splat fields relocated (no Splat tab)" });
  registerBatch("exalted2e.chat-card-shell", registerChatCardShell, { displayName: "Chat card shell (Phase 1)" });
  registerBatch("exalted2e.chat-card-phase2", registerChatCardPhase2, { displayName: "Chat card shell (Phase 2)" });
  registerBatch("exalted2e.chat-card-bugfix", registerChatCardBugfix, { displayName: "Chat card bug fixes" });
  registerBatch("exalted2e.chat-card-phase3", registerChatCardPhase3, { displayName: "Chat card notices (Phase 3)" });
  registerBatch("exalted2e.dialog-shells",    registerDialogShells,    { displayName: "Dialog shells (render)" });
  registerBatch("exalted2e.app-shells",       registerAppShells,       { displayName: "App shells (render)" });
  registerBatch("exalted2e.migration.runner", registerMigrationRunner, { displayName: "Migration runner (smoke)" });
  registerBatch("exalted2e.styles.computed",  registerComputedStyles,  { displayName: "Computed styles (token resolution)" });

});
