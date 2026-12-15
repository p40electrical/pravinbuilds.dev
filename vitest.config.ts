import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.{ts,tsx}", "packages/**/*.test.mjs", "workers/**/*.test.ts"],
    exclude: ["tests/**", "node_modules/**", "dist/**"],
  },
});
