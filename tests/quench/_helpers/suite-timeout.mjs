/**
 * Per-test timeout for every exalted2e Quench batch.
 *
 * Many tests (actor/item creation + sheet render + round-trip) sit near or
 * above mocha's 2000ms default. Setting `quench.mocha.timeout()` does not
 * stick: `quench.runBatches()` replaces `mocha.suite` with a fresh root Suite
 * (timeout 2000) on every run. Quench does, however, invoke each batch
 * function as `fn.apply(batchRootSuite, [context])` inside its own
 * `describe("<key>_root", …)`, and mocha child suites copy their parent's
 * timeout when created — so setting `this.timeout()` there covers the whole
 * batch, for manual runs from the Quench window and for CI alike.
 */
export const QUENCH_TEST_TIMEOUT_MS = 15000;

/** Wrap a Quench batch function so its root suite uses `ms` as the timeout. */
export function withSuiteTimeout(fn, ms = QUENCH_TEST_TIMEOUT_MS) {
  return function batchWithTimeout(context) {
    if (typeof this?.timeout === "function") this.timeout(ms);
    return fn.call(this, context);
  };
}
