import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.{ts,tsx}", "packages/**/*.test.mjs"],
    exclude: ["tests/**", "node_modules/**", "dist/**"],
  },
});
