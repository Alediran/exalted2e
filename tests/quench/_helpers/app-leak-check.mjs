// tests/quench/_helpers/app-leak-check.mjs
// After each test: close the Foundry applications (dialogs, sheets) that the test
// opened and left behind, and log the dangerous ones.
//
// Why: a dialog with no element makes Foundry throw "Cannot read properties of null
// (reading 'offsetWidth')" on every window resize, and Mocha blames whatever test is
// running then. A leftover dialog with a fixed id also makes the next dialog with that
// id skip its render.
//
// Foundry keeps some applications registered all the time (some with no element), so
// only applications that appeared DURING the test count: the wrapper records the
// registered applications before each test and compares after it.

/**
 * Pure: the application objects in `apps` that were not registered before the test.
 * Matching is by object, so a new application that reuses an old id still counts.
 * @param {Iterable<object>} apps    foundry.applications.instances.values() after the test
 * @param {Set<object>} [before]     the application objects registered before the test
 */
export function newApps(apps, before = new Set()) {
  const out = [];
  for (const app of apps ?? []) {
    if (!before.has(app)) out.push(app);
  }
  return out;
}

/** Pure: a short description of one application, for the log. */
export function describeApp(app) {
  return {
    id: String(app?.id ?? "?"),
    name: String(app?.constructor?.name ?? "?"),
    title: String(app?.title ?? app?.options?.window?.title ?? ""),
    rendered: !!app?.rendered,
    hasElement: !!app?.element,
  };
}

/**
 * Pure: descriptions of the applications that appeared during the test.
 * @returns {{ id: string, name: string, title: string, rendered: boolean, hasElement: boolean }[]}
 */
export function leakedApps(apps, before = new Set()) {
  return newApps(apps, before).map(describeApp);
}

/**
 * Pure: is this leak worth a log line? An unanswered DialogV2 or an application with
 * no element breaks window resizes and the next test. A sheet left open does not.
 */
export function isDangerousLeak(entry) {
  return entry?.name === "DialogV2" || entry?.hasElement === false;
}

/**
 * Dialogs the SYSTEM opens by itself during a test (so the test never closes them).
 * The createCombatant hook opens the Join War dialog for every unit combatant, and the
 * dialog has a fixed id: a leftover one makes the next Join War dialog skip its render.
 */
export const AUTO_OPENED_APP_IDS = ["ex2e-join-war-dialog"];

/** Pure: the open applications whose id is on the auto-opened list. */
export function autoOpenedApps(apps) {
  const out = [];
  for (const app of apps ?? []) {
    if (AUTO_OPENED_APP_IDS.includes(app?.id)) out.push(app);
  }
  return out;
}

/**
 * Wrap a Quench batch function: a root-level beforeEach records the registered
 * applications, and an afterEach closes every application the test left open. It logs
 * only the dangerous ones, with the title of the test that just ran, so the test can
 * be fixed at the source.
 */
export function withAppLeakCheck(fn) {
  return function batchWithAppLeakCheck(context) {
    const addBefore = context?.beforeEach ?? this?.beforeEach?.bind(this);
    const addAfter  = context?.afterEach  ?? this?.afterEach?.bind(this);
    if (typeof addBefore === "function" && typeof addAfter === "function") {
      let before = new Set();
      addBefore(() => {
        const apps = globalThis.foundry?.applications?.instances;
        before = new Set(apps ? apps.values() : []);
      });
      addAfter(async function () {
        const testTitle = this?.currentTest?.title ?? "(unknown)";
        try {
          const apps = globalThis.foundry?.applications?.instances;
          if (!apps) return;
          const left = newApps(apps.values(), before);
          const dangerous = left.map(describeApp).filter(isDangerousLeak);
          if (dangerous.length) {
            const names = dangerous.map(a => `${a.name}#${a.id}${a.title ? ` "${a.title}"` : ""}`).join(", ");
            console.error(`exalted2e | quench: application left open after test: ${names}`,
              { test: testTitle, leaked: dangerous });
          }
          // Close everything the test left open, plus the dialogs the system opens by itself.
          const toClose = new Set([...left, ...autoOpenedApps([...apps.values()])]);
          for (const app of toClose) {
            try { await app.close(); } catch (_e) { /* already closing */ }
          }
        } catch (err) { /* diagnostics must never fail a test */ }
      });
    }
    return fn.call(this, context);
  };
}
