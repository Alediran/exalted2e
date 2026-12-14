// module/hooks/live-ui.mjs
// Adds a Session Log button to the chat tab, left of the Export Chat Log button,
// while the ephemeral UI is on.

import { isEnabled } from "../live/live.mjs";

export function registerLiveUiHooks() {
  Hooks.on("renderChatLog", (app, html) => {
    if (!isEnabled()) return;
    const el = html instanceof HTMLElement ? html : (html?.[0] ?? html);
    if (!el?.querySelector) return;

    // The control row can render in more than one place (sidebar and popout), so handle each.
    const exports = el.querySelectorAll('.control-buttons [data-action="export"]');
    const targets = exports.length ? [...exports] : [];
    for (const exp of targets) {
      const row = exp.parentElement;
      if (row.querySelector(".ex2e-live-log-btn")) continue;
      row.insertBefore(buildButton(), exp);
    }
    // Non-GM users have no export button: fall back to the chat controls row.
    if (!targets.length && !el.querySelector(".ex2e-live-log-btn")) {
      const row = el.querySelector("#chat-controls");
      if (row) row.append(buildButton());
    }
  });
}

function buildButton() {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "ui-control icon fa-solid fa-list ex2e-live-log-btn";
  btn.dataset.tooltip = game.i18n.localize("EX2E.LiveSessionLogTitle");
  btn.setAttribute("aria-label", game.i18n.localize("EX2E.LiveSessionLogTitle"));
  btn.addEventListener("click", () => game.exalted2e.live.openLog());
  return btn;
}
