import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL(".", import.meta.url));

/**
 * Integration tests against a real Postgres (docker-compose.test.yml or CI service).
 * Files run one at a time because they share the database; tests inside a file run
 * in order and may build on each other's state.
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": root,
      // Server modules guard themselves with `import "server-only"`; tests are a server.
      "server-only": fileURLToPath(new URL("./tests/integration/support/empty-module.ts", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["tests/integration/**/*.test.ts"],
    globalSetup: ["tests/integration/support/global-setup.ts"],
    setupFiles: ["tests/integration/support/env.ts"],
    fileParallelism: false,
    sequence: { concurrent: false },
    testTimeout: 60_000,
    hookTimeout: 180_000,
  },
});
