// tests/quench/_helpers/app-leak-check.mjs
// Diagnostic: after each test, report Foundry applications (dialogs, sheets)
// that are still open or that lost their element. A dialog with no element
// makes Foundry throw "Cannot read properties of null (reading 'offsetWidth')"
// on every window resize, and Mocha blames whatever test is running then.

/**
 * Pure: describe the applications that look leaked.
 * @param {Iterable<object>} apps  foundry.applications.instances.values()
 * @returns {{ id: string, name: string, title: string, rendered: boolean, hasElement: boolean }[]}
 */
export function leakedApps(apps) {
  const out = [];
  for (const app of apps ?? []) {
    const hasElement = !!app?.element;
    const rendered   = !!app?.rendered;
    // An open DialogV2 after a test is a leak; so is any app that is
    // registered but has no element.
    const isDialog = app?.constructor?.name === "DialogV2";
    if ((isDialog && rendered) || !hasElement) {
      out.push({
        id: String(app?.id ?? "?"),
        name: String(app?.constructor?.name ?? "?"),
        title: String(app?.title ?? app?.options?.window?.title ?? ""),
        rendered, hasElement,
      });
    }
  }
  return out;
}

/**
 * Wrap a Quench batch function: add a root-level afterEach that logs leaked
 * applications together with the title of the test that just ran.
 */
export function withAppLeakCheck(fn) {
  return function batchWithAppLeakCheck(context) {
    const addAfter = context?.afterEach ?? this?.afterEach?.bind(this);
    if (typeof addAfter === "function") {
      addAfter(function () {
        try {
          const apps = globalThis.foundry?.applications?.instances;
          if (!apps) return;
          const leaked = leakedApps(apps.values());
          if (leaked.length) {
            console.error("exalted2e | quench: leaked application after test",
              { test: this?.currentTest?.title ?? "(unknown)", leaked });
          }
        } catch (err) { /* diagnostics must never fail a test */ }
      });
    }
    return fn.call(this, context);
  };
}
