import { describe, it, expect, vi } from "vitest";
import { ToastQueue } from "../../module/live/toast-queue.mjs";
import { ModalQueue } from "../../module/live/modal-queue.mjs";

describe("ToastQueue", () => {
  it("shows up to max toasts and queues the rest", () => {
    const q = new ToastQueue({ max: 2 });
    q.push({ id: "a" }); q.push({ id: "b" }); q.push({ id: "c" });
    expect(q.visible().map(t => t.id)).toEqual(["a", "b"]);
    expect(q.pending().map(t => t.id)).toEqual(["c"]);
  });
  it("promotes a pending toast when one is dismissed", () => {
    const q = new ToastQueue({ max: 1 });
    q.push({ id: "a" }); q.push({ id: "b" });
    expect(q.dismiss("a")).toBe(true);
    expect(q.visible().map(t => t.id)).toEqual(["b"]);
  });
  it("dismisses a pending toast without showing it", () => {
    const q = new ToastQueue({ max: 1 });
    q.push({ id: "a" }); q.push({ id: "b" });
    expect(q.dismiss("b")).toBe(true);
    expect(q.pending()).toEqual([]);
  });
  it("returns false for an unknown id and gives toasts a default ttl", () => {
    const q = new ToastQueue();
    expect(q.dismiss("zzz")).toBe(false);
    q.push({ id: "a" });
    expect(q.visible()[0].ttl).toBe(6000);
  });
  it("notifies subscribers and clears", () => {
    const q = new ToastQueue();
    const fn = vi.fn();
    q.subscribe(fn);
    q.push({ id: "a" }); q.clear();
    expect(fn).toHaveBeenCalledTimes(2);
    expect(q.visible()).toEqual([]);
  });
});

describe("ModalQueue", () => {
  it("shows one item at a time in FIFO order", () => {
    const q = new ModalQueue();
    q.enqueue({ id: "a" }); q.enqueue({ id: "b" });
    expect(q.current().id).toBe("a");
    q.remove("a");
    expect(q.current().id).toBe("b");
    q.remove("b");
    expect(q.current()).toBeNull();
  });
  it("ignores a duplicate id", () => {
    const q = new ModalQueue();
    expect(q.enqueue({ id: "a" })).toBe(true);
    expect(q.enqueue({ id: "a" })).toBe(false);
    expect(q.size).toBe(1);
  });
  it("can remove a queued item that is not current, and clear", () => {
    const q = new ModalQueue();
    q.enqueue({ id: "a" }); q.enqueue({ id: "b" });
    expect(q.remove("b")).toBe(true);
    expect(q.remove("zzz")).toBe(false);
    q.clear();
    expect(q.size).toBe(0);
  });
  it("notifies subscribers", () => {
    const q = new ModalQueue();
    const fn = vi.fn();
    q.subscribe(fn);
    q.enqueue({ id: "a" }); q.remove("a");
    expect(fn).toHaveBeenCalledTimes(2);
  });
  it("all() returns a copy of the queue", () => {
    const q = new ModalQueue();
    q.enqueue({ id: "a" }); q.enqueue({ id: "b" });
    const list = q.all();
    expect(list.map(i => i.id)).toEqual(["a", "b"]);
    list.pop();
    expect(q.size).toBe(2);
  });
});
