/**
 * Notice cards: the short "something happened" chat lines (Phase 3).
 * Spec: docs/superpowers/specs/2026-11-27-chat-card-design-system-design.md
 *
 * Each kind in NOTICE_KINDS gives an icon, a card family, a title key, a text
 * function and (optionally) a GM badge and a result banner. `params` are RAW
 * values (never pre-escaped): buildCardHtml escapes title and subtitle once.
 *
 * Pure part (Vitest): buildNoticeSpec, buildNoticeCardHtml, noticeMessageData.
 * Foundry part: postNotice (needs the ChatMessage global).
 */
import { buildCardHtml } from "./chat-card.mjs";
import { hazardDamageMessage } from "../data/region-behaviors/hazard-math.mjs";
import { presentOrLegacy, liveAudienceAll, liveAudienceGMs } from "../live/gate.mjs";
import { noticeEventFields } from "../live/builders.mjs";

/** Text = a localized format string whose placeholders are the params. */
const fmt   = key => (p, i18n) => i18n.format(key, p);
/** Text = a localized plain string. */
const plain = key => (_p, i18n) => i18n.localize(key);

export const NOTICE_KINDS = {
  // ── Combat and hazard ───────────────────────────────────────────────────
  aimBanked: {
    family: "notice", icon: "fa-solid fa-crosshairs", titleKey: "EX2E.NoticeAim",
    text: fmt("EX2E.AimFullyBanked"),
  },
  hazardImmune: {
    family: "combat", icon: "fa-solid fa-triangle-exclamation", titleKey: "EX2E.NoticeHazard",
    text: (p, i18n) => `${p.actor} ${i18n.localize("EX2E.HazardImmune")} ${p.hazard}.`,
  },
  hazardResisted: {
    family: "combat", icon: "fa-solid fa-triangle-exclamation", titleKey: "EX2E.NoticeHazard",
    text: (p, i18n) => `${p.actor} ${i18n.localize("EX2E.HazardResisted")} (${p.hazard}).`,
  },
  hazardDamage: {
    family: "combat", icon: "fa-solid fa-triangle-exclamation", titleKey: "EX2E.NoticeHazard",
    // Null when nothing was dealt (0 hits): buildNoticeSpec then returns null.
    text: (p, i18n) => hazardDamageMessage(
      { actorName: p.actor, hits: p.hits, traumaType: p.traumaType, hazardName: p.hazard }, i18n),
  },
  statusResistAutoFail: {
    family: "notice", icon: "fa-solid fa-ban", titleKey: "EX2E.NoticeStatusResist",
    text: fmt("EX2E.StatusResistAutoFail"),
  },

  // ── Charm, anima, training, resplendent ─────────────────────────────────
  illusionDisbelieved: {
    family: "notice", icon: "fa-solid fa-eye", titleKey: "EX2E.NoticeIllusion",
    text: fmt("EX2E.IllusionDisbelievedSuccess"),
    banner: { state: "success", textKey: "EX2E.NoticeIllusionDisbelieved" },
  },
  illusionHolds: {
    family: "notice", icon: "fa-solid fa-eye", titleKey: "EX2E.NoticeIllusion",
    text: plain("EX2E.IllusionHolds"),
    banner: { state: "failure", textKey: "EX2E.NoticeIllusionHolds" },
  },
  animaPowerAutoActivated: {
    family: "anima", icon: "fa-solid fa-fire", titleKey: "EX2E.NoticeAnimaPower",
    text: fmt("EX2E.AnimaPowerAutoActivated"),
  },
  animaPowerActivated: {
    family: "anima", icon: "fa-solid fa-fire", titleKey: "EX2E.NoticeAnimaPower",
    text: fmt("EX2E.AnimaPowerActivated"),
  },
  animaPowerDeactivated: {
    family: "anima", icon: "fa-solid fa-fire", titleKey: "EX2E.NoticeAnimaPower",
    text: fmt("EX2E.AnimaPowerDeactivated"),
  },
  trainingStarted: {
    family: "notice", icon: "fa-solid fa-graduation-cap", titleKey: "EX2E.NoticeTraining",
    text: fmt("EX2E.TrainingStarted"),
  },
  trainingCompleted: {
    family: "notice", icon: "fa-solid fa-graduation-cap", titleKey: "EX2E.NoticeTraining",
    text: fmt("EX2E.TrainingCompleted"),
  },
  resplendentEnded: {
    family: "charm", icon: "fa-solid fa-mask", titleKey: "EX2E.NoticeResplendent",
    text: fmt("EX2E.ResplendentEndedChat"),
  },
  resplendentDon: {
    family: "charm", icon: "fa-solid fa-mask", titleKey: "EX2E.NoticeResplendent",
    text: fmt("EX2E.ResplendentDonChat"),
  },
  resplendentShuck: {
    family: "charm", icon: "fa-solid fa-mask", titleKey: "EX2E.NoticeResplendent",
    text: fmt("EX2E.ResplendentShuckChat"),
  },
  resistanceSpentWP: {
    family: "gm", gm: true, icon: "fa-solid fa-shield-halved", titleKey: "EX2E.NoticeResistance",
    text: fmt("EX2E.ResistanceSpentWP"),
  },

  // ── GM, Circle, Blasphemy, Shaping ──────────────────────────────────────
  patternBite: {
    family: "gm", gm: true, icon: "fa-solid fa-spider", titleKey: "EX2E.NoticePatternBite",
    text: plain("EX2E.PatternBiteFallback"),
  },
  gremlinConverted: {
    family: "gm", gm: true, icon: "fa-solid fa-ghost", titleKey: "EX2E.NoticeGremlin",
    text: fmt("EX2E.GremlinConverted"),
  },
  circleXpAwarded: {
    family: "notice", icon: "fa-solid fa-users", titleKey: "EX2E.NoticeCircle",
    text: (p, i18n) => {
      const note = p.note ? ` (${p.note})` : "";
      const base = p.each
        ? i18n.format("EX2E.CircleXPAwardedEach", { note })
        : i18n.format("EX2E.CircleXPAwarded", { xp: p.xp, note });
      return p.names ? `${base} · ${p.names}` : base;
    },
  },
  circleRestComplete: {
    family: "notice", icon: "fa-solid fa-campground", titleKey: "EX2E.NoticeCircle",
    text: plain("EX2E.CircleRestComplete"),
  },
  blasphemyNoCelestials: {
    family: "gm", gm: true, icon: "fa-solid fa-skull", titleKey: "EX2E.NoticeBlasphemy",
    text: plain("EX2E.BlasphemyNoCelestials"),
  },
  blasphemySensed: {
    family: "gm", gm: true, icon: "fa-solid fa-skull", titleKey: "EX2E.NoticeBlasphemy",
    text: fmt("EX2E.BlasphemySensingSuccess"),
    banner: { state: "success", textKey: "EX2E.NoticeSensed" },
  },
  blasphemyUnaware: {
    family: "gm", gm: true, icon: "fa-solid fa-skull", titleKey: "EX2E.NoticeBlasphemy",
    text: fmt("EX2E.BlasphemySensingFailure"),
    banner: { state: "failure", textKey: "EX2E.NoticeNotSensed" },
  },
  shapingInterrupted: {
    family: "sorcery", icon: "fa-solid fa-hand-sparkles", titleKey: "EX2E.NoticeShaping",
    text: fmt("EX2E.ShapingInterrupted"),
  },
  shapingInterruptedBy: {
    family: "sorcery", icon: "fa-solid fa-hand-sparkles", titleKey: "EX2E.NoticeShaping",
    text: fmt("EX2E.ShapingInterruptedBy"),
  },
};

/**
 * Card fields (input of buildCardHtml) for a kind, or null when the kind has
 * no text for these params (e.g. hazard damage with 0 hits).
 */
export function buildNoticeSpec(kind, params = {}, i18n) {
  const def = NOTICE_KINDS[kind];
  if (!def) throw new Error(`exalted2e | unknown notice kind "${kind}"`);
  const subtitle = def.text(params, i18n);
  if (subtitle === null || subtitle === undefined || subtitle === "") return null;
  const spec = {
    family:   def.family,
    icon:     def.icon,
    title:    i18n.localize(def.titleKey),
    subtitle,
  };
  if (def.gm) spec.gm = true;
  if (def.banner) spec.banner = { state: def.banner.state, text: i18n.localize(def.banner.textKey) };
  return spec;
}

/** Card HTML for a kind, or null when there is nothing to say. */
export function buildNoticeCardHtml(kind, params, i18n) {
  const spec = buildNoticeSpec(kind, params, i18n);
  return spec ? buildCardHtml(spec) : null;
}

/**
 * Data object for ChatMessage.create, or null. Only the options that are set
 * are copied (a style of 0 is kept).
 */
export function noticeMessageData(kind, params, i18n, { speaker, whisper, style, flags } = {}) {
  const content = buildNoticeCardHtml(kind, params, i18n);
  if (content === null) return null;
  const data = { content };
  if (speaker) data.speaker = speaker;
  if (whisper) data.whisper = whisper;
  if (style !== undefined && style !== null) data.style = style;
  if (flags) data.flags = flags;
  return data;
}

/**
 * Who sees a notice toast. GM kinds and whispers go to the GMs (plus the whisper
 * ids and the sender for a whisper); every other kind goes to everyone connected.
 */
export function noticeAudience(def, { whisper } = {}) {
  const hasWhisper = Array.isArray(whisper) && whisper.length > 0;
  if (hasWhisper) return [...new Set([...liveAudienceGMs(whisper), ...(globalThis.game?.user?.id ? [game.user.id] : [])])];
  if (def?.gm) return liveAudienceGMs();
  return liveAudienceAll();
}

/**
 * Post a notice card. `actor` sets the speaker; pass `speaker` instead for a
 * custom one; with neither, Foundry uses the current user. Returns the
 * ChatMessage, or null when the kind had nothing to say.
 * Setting `ephemeralUi` on: shows a toast and a log entry instead and returns null.
 */
export async function postNotice(kind, params = {}, { actor = null, ...opts } = {}) {
  const spec = buildNoticeSpec(kind, params, game.i18n);
  if (!spec) return null;
  return presentOrLegacy(
    () => noticeEventFields(kind, spec, { audience: noticeAudience(NOTICE_KINDS[kind], opts) }),
    async () => {
      const speaker = actor ? ChatMessage.getSpeaker({ actor }) : opts.speaker;
      const data = noticeMessageData(kind, params, game.i18n, { ...opts, speaker });
      return data ? ChatMessage.create(data) : null;
    }
  );
}
