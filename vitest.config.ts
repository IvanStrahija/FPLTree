import { defineConfig } from "vitest/config";

// Engine tests are pure TS: plain node environment, no Cloudflare plugin.
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "worker/**/*.test.ts"],
  },
});
