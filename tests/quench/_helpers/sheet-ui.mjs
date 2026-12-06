// tests/quench/_helpers/sheet-ui.mjs
// Small DOM helpers for tests that drive a rendered sheet: open it, wait for
// the element, and fire drag and drop events with a JSON payload.

import { waitFor } from "./wait.mjs";

/** Render `doc.sheet` and wait until it has an element. Returns the sheet. */
export async function openSheet(doc) {
  await doc.sheet.render(true);
  await waitFor(() => doc.sheet.rendered && !!doc.sheet.element);
  return doc.sheet;
}

/** Close `doc.sheet`, ignoring errors (use in finally blocks). */
export async function closeSheet(doc) {
  try { await doc.sheet.close(); } catch { /* already closed */ }
}

/** A DataTransfer carrying `payload` as JSON under text/plain. */
export function jsonTransfer(payload) {
  const dt = new DataTransfer();
  dt.setData("text/plain", JSON.stringify(payload));
  return dt;
}

/** Fire a drag event of `type` (dragstart, dragover, dragleave, drop) on `el`. */
export function fireDrag(el, type, payload = null) {
  const dt = payload ? jsonTransfer(payload) : new DataTransfer();
  const ev = new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt });
  el.dispatchEvent(ev);
  return { event: ev, dataTransfer: dt };
}
