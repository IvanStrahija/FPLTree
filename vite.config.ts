import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  // A second dev server (e.g. an e2e run on another port) must use its own dep-optimizer cache,
  // otherwise both servers rewrite node_modules/.vite and the browser hangs on /node_modules/.vite/deps/*.
  cacheDir: process.env.VITE_CACHE_DIR ?? "node_modules/.vite",
  plugins: [react(), cloudflare()],
});
