import { describe, it, expect, vi } from "vitest";
import { LiveTransport, SOCKET_NAME } from "../../module/live/transport.mjs";
import { buildEvent } from "../../module/live/events.mjs";

/** Fake socket hub: emit() delivers to the listed recipients, never back to the sender. */
function hub() {
  const clients = new Map();
  const socketFor = id => ({
    on: (name, fn) => { if (name === SOCKET_NAME) clients.set(id, fn); },
    emit: (name, data, opts = {}) => {
      for (const [uid, fn] of clients) {
        if (uid === id) continue;
        if (opts.recipients && !opts.recipients.includes(uid)) continue;
        fn(structuredClone(data));
      }
    },
  });
  return socketFor;
}

function pair() {
  const socketFor = hub();
  const mk = id => {
    const onEvent = vi.fn(), onClose = vi.fn();
    const t = new LiveTransport({ socket: socketFor(id), selfId: id, onEvent, onClose });
    t.listen();
    return { t, onEvent, onClose };
  };
  return { owner: mk("owner"), def: mk("def"), gm: mk("gm"), other: mk("other") };
}

const ev = (extra = {}) => buildEvent({ type: "attack.declared", audience: ["owner", "def", "gm"], ownerId: "owner", ...extra });

describe("LiveTransport.publish", () => {
  it("delivers to audience members only, including the sender", async () => {
    const { owner, def, gm, other } = pair();
    const e = ev();
    await owner.t.publish(e);
    expect(owner.onEvent).toHaveBeenCalledTimes(1);
    expect(def.onEvent).toHaveBeenCalledTimes(1);
    expect(gm.onEvent).toHaveBeenCalledTimes(1);
    expect(other.onEvent).not.toHaveBeenCalled();
  });
  it("does not deliver locally when the sender is not in the audience", async () => {
    const { owner, def } = pair();
    await owner.t.publish(ev({ audience: ["def"] }));
    expect(owner.onEvent).not.toHaveBeenCalled();
    expect(def.onEvent).toHaveBeenCalledTimes(1);
  });
});

describe("LiveTransport.ask", () => {
  const prompt = { choices: [{ id: "defend", label: "Defend" }, { id: "hit", label: "Take it" }] };

  it("resolves with a remote answer and closes the prompt for everyone", async () => {
    const { owner, def, gm } = pair();
    const e = ev({ prompt });
    const pending = owner.t.ask(e);
    await Promise.resolve();
    def.t.answer(e.prompt.id, "defend", "owner");
    const result = await pending;
    expect(result).toEqual({ choice: "defend", answeredBy: "def", cancelled: false });
    const closeBody = { kind: "close", promptId: e.prompt.id, flowId: e.flowId, answeredBy: "def", cancelled: false };
    expect(owner.onClose).toHaveBeenCalledWith(closeBody);
    expect(def.onClose.mock.calls[0][0]).toMatchObject(closeBody);
    expect(gm.onClose.mock.calls[0][0]).toMatchObject(closeBody);
  });
  it("first reply wins when the GM answers after the defender", async () => {
    const { owner, def, gm } = pair();
    const e = ev({ prompt });
    const pending = owner.t.ask(e);
    await Promise.resolve();
    gm.t.answer(e.prompt.id, "hit", "owner");
    def.t.answer(e.prompt.id, "defend", "owner");
    expect((await pending).choice).toBe("hit");
  });
  it("lets the owner answer locally", async () => {
    const { owner } = pair();
    const e = ev({ prompt });
    const pending = owner.t.ask(e);
    expect(owner.t.answer(e.prompt.id, "defend", "owner")).toEqual({ accepted: true, flowId: e.flowId });
    expect((await pending).answeredBy).toBe("owner");
  });
  it("cancelFlow resolves the ask as cancelled and sends close", async () => {
    const { owner, def } = pair();
    const e = ev({ prompt });
    const pending = owner.t.ask(e);
    owner.t.cancelFlow(e.flowId);
    expect((await pending).cancelled).toBe(true);
    expect(def.onClose.mock.calls[0][0]).toMatchObject({ kind: "close", cancelled: true });
  });
  it("throws for an event without a prompt", async () => {
    const { owner } = pair();
    await expect(owner.t.ask(ev())).rejects.toThrow(/prompt/);
  });
});

describe("LiveTransport receive filter", () => {
  it("ignores messages for other actions", async () => {
    const socketFor = hub();
    const onEvent = vi.fn();
    const t = new LiveTransport({ socket: socketFor("a"), selfId: "a", onEvent, onClose: vi.fn() });
    t.listen();
    socketFor("b").emit(SOCKET_NAME, { action: "setCardState" });
    expect(onEvent).not.toHaveBeenCalled();
  });
});
