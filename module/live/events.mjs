// module/live/events.mjs
// Pure event builders for the ephemeral UI. No Foundry globals required.

export const EVENT_FAMILIES = Object.freeze(["roll", "attack", "charm", "status", "system"]);

let _seq = 0;
const defaultId = () =>
  globalThis.foundry?.utils?.randomID?.(16) ?? `live-${Date.now().toString(36)}-${(++_seq).toString(36)}`;

/**
 * Build a frozen event.
 * @param {object} fields  { type, audience, flowId?, family?, ownerId?, display?, payload?, prompt? }
 * @param {{ idFn?: () => string, now?: () => number }} [deps]
 */
export function buildEvent(fields = {}, { idFn = defaultId, now = Date.now } = {}) {
  const { type, audience, flowId, family = "system", ownerId = "", display, payload = {}, prompt = null } = fields;
  if (!type || typeof type !== "string") throw new Error("buildEvent: type is required");
  if (!Array.isArray(audience) || audience.length === 0) throw new Error("buildEvent: audience must list at least one user id");

  let builtPrompt = null;
  if (prompt) {
    if (!Array.isArray(prompt.choices) || prompt.choices.length === 0) throw new Error("buildEvent: a prompt needs at least one choice");
    builtPrompt = {
      id: prompt.id ?? idFn(),
      header: prompt.header ?? "",
      step: prompt.step ?? "",
      choices: prompt.choices.map(c => ({ id: String(c.id), label: String(c.label) })),
    };
  }

  const id = idFn();
  return Object.freeze({
    id,
    ts: now(),
    flowId: flowId ?? idFn(),
    family,
    type,
    ownerId,
    audience: [...new Set(audience)],
    display: { title: display?.title ?? type, lines: [...(display?.lines ?? [])], icon: display?.icon ?? "" },
    payload,
    prompt: builtPrompt,
  });
}

export function isValidEvent(e) {
  return !!e && typeof e === "object"
    && typeof e.id === "string" && typeof e.type === "string" && typeof e.flowId === "string"
    && Array.isArray(e.audience) && e.audience.length > 0
    && !!e.display && typeof e.display.title === "string";
}
