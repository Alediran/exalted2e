// module/hooks/live-ui.mjs
// Adds a Session Log button to the combat tracker while the ephemeral UI is on.

import { isEnabled } from "../live/live.mjs";

export function registerLiveUiHooks() {
  Hooks.on("renderCombatTracker", (app, html) => {
    if (!isEnabled()) return;
    const el = html instanceof HTMLElement ? html : (html?.[0] ?? html);
    if (!el?.querySelector) return;
    const host = el.querySelector("header") ?? el;
    if (host.querySelector(".ex2e-live-log-btn")) return;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ex2e-live-log-btn";
    btn.dataset.tooltip = game.i18n.localize("EX2E.LiveSessionLogTitle");
    btn.innerHTML = '<i class="fa-solid fa-list"></i>';
    btn.addEventListener("click", () => game.exalted2e.live.openLog());
    host.append(btn);
  });
}
