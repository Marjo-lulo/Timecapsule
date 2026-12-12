import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    env: { DB_NAME: "timecapsule_test" },
    fileParallelism: false,
  },
});