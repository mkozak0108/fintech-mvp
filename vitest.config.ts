import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Tests run against a dedicated database so `npm test` never touches dev data.
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["test/**/*.test.ts"],
    globalSetup: "./test/global-setup.ts",
    env: {
      DATABASE_URL: "postgres://postgres:postgres@localhost:5433/fintech_test",
    },
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
