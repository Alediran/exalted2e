import { describe, it, expect } from "vitest";
import { LiveTransport, SOCKET_NAME } from "../../module/live/transport.mjs";

// Two clients on one fake socket network.
function makeNet() {
  const handlers = new Map();
  const socketFor = userId => ({
    on: (name, fn) => { if (name === SOCKET_NAME) handlers.set(userId, fn); },
    emit: (name, msg, { recipients }) => { for (const r of recipients) handlers.get(r)?.(msg); },
  });
  return { socketFor };
}
const client = (net, selfId) => {
  const t = new LiveTransport({ socket: net.socketFor(selfId), selfId, onEvent: () => {}, onClose: () => {} });
  t.listen();
  return t;
};

describe("transport results", () => {
  it("delivers a remote result to the flow owner", async () => {
    const net = makeNet();
    const owner = client(net, "owner");
    const other = client(net, "other");
    const p = owner.awaitResult("f1", "attack.defend", { timeoutMs: 0 });
    other.sendResult("owner", "f1", "attack.defend", { value: { dv: 3 } });
    expect(await p).toEqual({ value: { dv: 3 }, error: null });
  });
  it("buffers a result that arrives first", async () => {
    const net = makeNet();
    const owner = client(net, "owner");
    const other = client(net, "other");
    other.sendResult("owner", "f1", "s", { value: 1 });
    expect((await owner.awaitResult("f1", "s", { timeoutMs: 0 })).value).toBe(1);
  });
  it("delivers locally when the sender owns the flow", async () => {
    const net = makeNet();
    const owner = client(net, "owner");
    const p = owner.awaitResult("f1", "s", { timeoutMs: 0 });
    owner.sendResult("owner", "f1", "s", { value: "me" });
    expect((await p).value).toBe("me");
  });
  it("cancelFlow cancels a waiting result", async () => {
    const net = makeNet();
    const owner = client(net, "owner");
    const p = owner.awaitResult("f1", "s", { timeoutMs: 0 });
    owner.cancelFlow("f1");
    expect(await p).toEqual({ cancelled: true });
  });
  it("the close message carries the flow id", async () => {
    const net = makeNet();
    const closes = [];
    const owner = new LiveTransport({ socket: net.socketFor("owner"), selfId: "owner", onEvent: () => {}, onClose: b => closes.push(b) });
    owner.listen();
    const other = client(net, "other");
    const event = { id: "e1", flowId: "f9", ownerId: "owner", audience: ["owner", "other"], prompt: { id: "p1", choices: [{ id: "a" }] } };
    const asked = owner.ask(event);
    other.answer("p1", "a", "owner");
    await asked;
    expect(closes[0]).toMatchObject({ promptId: "p1", flowId: "f9", answeredBy: "other" });
  });
});
