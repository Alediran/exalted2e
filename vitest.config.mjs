import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    clearMocks: false,
    mockReset: false,
    restoreMocks: false,
    setupFiles: ["./tests/_setup/foundry-mocks.mjs"],
    include: ["tests/**/*.test.mjs"],
    environment: "node",
    coverage: {
      provider: "v8",
      reporter: ["json", "text"],
      reportsDirectory: "coverage/vitest",
      include: ["module/**"],
      all: true,
    },
  },
});
