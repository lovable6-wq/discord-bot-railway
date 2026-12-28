import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    globalSetup: "tests/global.ts",
    fileParallelism: false,
    testTimeout: 30000,
    env: { DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgresql://postgres:localdev@localhost:5433/growth_test?connection_limit=3", LOG_LEVEL: "silent" },
  },
});
