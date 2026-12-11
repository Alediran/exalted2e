import { describe, it, expect } from "vitest";
import { createEphemeralPresenter } from "../../module/live/presenters/ephemeral.mjs";
import { SessionLog } from "../../module/live/log.mjs";
import { ToastQueue } from "../../module/live/toast-queue.mjs";
import { ModalQueue } from "../../module/live/modal-queue.mjs";
import { buildEvent } from "../../module/live/events.mjs";

function setup() {
  const log = new SessionLog(), toasts = new ToastQueue(), modals = new ModalQueue();
  const p = createEphemeralPresenter({ log, toasts, modals, format: (key, data) => `${key}:${data?.name ?? ""}` });
  return { log, toasts, modals, p };
}

describe("ephemeral presenter", () => {
  it("logs and toasts a plain event", async () => {
    const { log, toasts, modals, p } = setup();
    await p.present(buildEvent({ type: "roll.done", audience: ["u"], display: { title: "Rolled", lines: ["3 successes"] } }));
    expect(log.entries()[0]).toMatchObject({ title: "Rolled", type: "roll.done" });
    expect(toasts.visible()[0]).toMatchObject({ title: "Rolled", lines: ["3 successes"] });
    expect(modals.size).toBe(0);
  });
  it("a board update event changes the board entry in place with no toast", async () => {
    const { log, toasts, p } = setup();
    const board = buildEvent({ family: "roll", type: "gmpool.board", audience: ["u"], display: { title: "Pool", lines: ["Ana: 2"] } });
    await p.present(board);
    toasts.clear?.();
    const before = toasts.visible().length;
    const upd = buildEvent({ family: "roll", type: "gmpool.board", audience: ["u"], display: { title: "Pool", lines: ["Ana: 2", "Bo: 0"] }, payload: { boardId: board.id } });
    await p.present(upd);
    expect(log.entries().length).toBe(1);
    expect(log.entries()[0]).toMatchObject({ id: board.id, lines: ["Ana: 2", "Bo: 0"], ts: upd.ts });
    expect(toasts.visible().length).toBe(before);
  });
  it("a board update with an unknown boardId falls back to push", async () => {
    const { log, p } = setup();
    const upd = buildEvent({ family: "roll", type: "gmpool.board", audience: ["u"], display: { title: "Pool", lines: ["x"] }, payload: { boardId: "gone" } });
    await p.present(upd);
    expect(log.entries().length).toBe(1);
    expect(log.entries()[0].id).toBe(upd.id);
  });
  it("queues a prompt event as a modal and logs it, without a toast", async () => {
    const { log, toasts, modals, p } = setup();
    const e = buildEvent({ type: "attack.declared", audience: ["u"], ownerId: "o", prompt: { choices: [{ id: "a", label: "A" }] } });
    await p.present(e);
    expect(modals.current()).toMatchObject({ id: e.prompt.id, event: e });
    expect(log.entries().length).toBe(1);
    expect(toasts.visible()).toEqual([]);
  });
  it("closePrompt removes the modal and toasts who answered", async () => {
    const { toasts, modals, p } = setup();
    const e = buildEvent({ type: "t", audience: ["u"], prompt: { choices: [{ id: "a", label: "A" }] } });
    await p.present(e);
    await p.closePrompt({ promptId: e.prompt.id, answeredByName: "Ana", cancelled: false }, { selfName: "Bo" });
    expect(modals.size).toBe(0);
    expect(toasts.visible()[0].title).toBe("EX2E.LiveAnsweredBy:Ana");
  });
  it("closePrompt does not toast when we answered ourselves", async () => {
    const { toasts, p } = setup();
    const e = buildEvent({ type: "t", audience: ["u"], prompt: { choices: [{ id: "a", label: "A" }] } });
    await p.present(e);
    await p.closePrompt({ promptId: e.prompt.id, answeredByName: "Bo", cancelled: false }, { selfName: "Bo" });
    expect(toasts.visible()).toEqual([]);
  });
  it("closePrompt toasts a cancel", async () => {
    const { toasts, p } = setup();
    const e = buildEvent({ type: "t", audience: ["u"], prompt: { choices: [{ id: "a", label: "A" }] } });
    await p.present(e);
    await p.closePrompt({ promptId: e.prompt.id, cancelled: true }, { selfName: "Bo" });
    expect(toasts.visible()[0].title).toBe("EX2E.LivePromptCancelled:");
  });
});
