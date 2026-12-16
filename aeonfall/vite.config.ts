import { defineConfig } from "vitest/config";

export default defineConfig({
  base: "./",
  worker: { format: "es" },
  build: { target: "es2022", sourcemap: true },
  server: { host: true },
  test: { environment: "node", include: ["tests/**/*.test.ts"], testTimeout: 300_000 },
});
