import { defineConfig } from "vitest/config";

// Asingkan daripada vite.config.ts (yang menetapkan root: src/web untuk frontend).
export default defineConfig({
  test: { root: ".", include: ["tests/**/*.test.{mjs,ts}"] },
});
