import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  root: ".",
  build: { outDir: "dist", emptyOutDir: true },
  server: { port: 5173, proxy: { "/api": `http://localhost:${process.env.DAPP_API_PORT ?? 8787}` } },
  test: { include: ["tests/**/*.test.ts"], environment: "node" },
} as any);
