import { describe, it, expect } from "vitest";
import { withSuiteTimeout, QUENCH_TEST_TIMEOUT_MS } from "./_helpers/suite-timeout.mjs";

/** Minimal stand-in for a mocha Suite: timeout(n) sets, timeout() reads. */
function fakeSuite() {
  let t = 2000;
  return { timeout(n) { if (n === undefined) return t; t = n; return this; } };
}

describe("withSuiteTimeout", () => {
  it("sets the suite timeout before the batch registers its tests", () => {
    const suite = fakeSuite();
    let seen;
    const wrapped = withSuiteTimeout(function () { seen = this.timeout(); });
    wrapped.call(suite, {});
    expect(seen).toBe(QUENCH_TEST_TIMEOUT_MS);
    expect(suite.timeout()).toBe(15000);
  });

  it("passes the context and `this` through and returns the batch result", () => {
    const suite = fakeSuite();
    const ctx = { it: () => {} };
    const wrapped = withSuiteTimeout(function (c) { return [this, c]; }, 9000);
    const [self, c] = wrapped.call(suite, ctx);
    expect(self).toBe(suite);
    expect(c).toBe(ctx);
    expect(suite.timeout()).toBe(9000);
  });

  it("is a no-op on the timeout when `this` is not a suite", () => {
    const wrapped = withSuiteTimeout(c => c.value);
    expect(wrapped.call(undefined, { value: 7 })).toBe(7);
  });
});
