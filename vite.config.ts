import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

// `--mode demo` builds the server-less version for GitHub Pages: server modules that persist
// through ./db get the in-memory store instead of SQLite.
export default defineConfig(({ mode }) => ({
  base: mode === "demo" ? "/kairos/" : "/",
  resolve: mode === "demo" ? { alias: [{ find: /^\.\/db$/, replacement: fileURLToPath(new URL("./src/client/demo/memoryDb.ts", import.meta.url)) }] } : {},
  plugins: [react(), tailwindcss()],
  root: ".",
  build: { outDir: mode === "demo" ? "dist-demo" : "dist", emptyOutDir: true },
  // Polling: native file events are unreliable on the external drive this project lives on,
  // which left the dev server serving stale modules.
  server: { port: 5173, watch: { usePolling: true, interval: 300 }, proxy: { "/api": `http://localhost:${process.env.DAPP_API_PORT ?? 8787}` } },
  test: { include: ["tests/**/*.test.ts"], environment: "node" },
}) as any);
