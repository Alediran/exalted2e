// tests/ci/_quench-reorg-fixtures.mjs
// Inline fixtures shared by the two quench-reorg Vitest files. Not a test file (no .test in the name).
export const src = (...lines) => lines.join("\n");

export const BUGFIX = src(
  "// header comment",
  'import { sweep, register } from "../_helpers/cleanup.mjs";',
  'import { assertTestWorld, getTestScene } from "../_helpers/world.mjs";',
  'import { ExaltedRoll } from "../../../module/rolls/exalted-roll.mjs";',
  "",
  "async function waitFor(p) {",
  "  return p;",
  "}",
  "",
  "/** Place a token. */",
  "async function place(actor) {",
  "  const scene = getTestScene();",
  "  register(actor, scene);",
  "}",
  "",
  "const TPL = name => `x/${name}.hbs`;",
  "",
  "export function registerBugfix(context) {",
  "  const { describe, it, assert, before, afterEach } = context;",
  "",
  '  describe("First", () => {',
  "    before(() => assertTestWorld());",
  "    afterEach(async () => { await sweep(); });",
  "",
  '    it("[CB-1] one", async () => { await waitFor(1); });',
  "  });",
  "",
  '  describe("Second", () => {',
  '    it("[CB-2] two", async () => { new ExaltedRoll(); place(TPL("a")); });',
  '    it("[CB-3] three", () => {});',
  "  });",
  "",
  "  // later tasks add blocks here",
  "}",
);

export const INDEX = src(
  "/** header */",
  'import { withSuiteTimeout } from "./_helpers/suite-timeout.mjs";',
  "",
  'import { registerA } from "./old/a.mjs";',
  'import { registerB, registerB2 } from "./old/b.mjs";',
  'import { registerC } from "./old/c.mjs";',
  "// NOTE: kept",
  "",
  'Hooks.once("quenchReady", async quench => {',
  "  const registerBatch = (key, fn, opts) => quench.registerBatch(key, withSuiteTimeout(fn), opts);",
  "  if (x) y();",
  '  registerBatch("t.a", registerA, { displayName: "A" });',
  '  registerBatch("t.b", registerB, { displayName: "B" });',
  '  registerBatch("t.b2", registerB2, { displayName: "B2" });',
  '  registerBatch("t.c", registerC, { displayName: "C" });',
  "});",
  "",
);

export const TARGETS = [
  { to: "one/a.mjs", code: "ONE-A", from: "old/a.mjs", registers: ["registerA"] },
  { to: "one/b.mjs", code: "ONE-B", from: "old/b.mjs", registers: ["registerB", "registerB2"] },
  { to: "two/c.mjs", code: "TWO-C", from: "old/c.mjs", registers: ["registerC"] },
];
export const MANIFEST = { version: 1, targets: TARGETS };
export const FIXTURE_FILES = ["a", "b", "c"].map(n => `tests/quench/old/${n}.mjs`);
