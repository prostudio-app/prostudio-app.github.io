import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// base "./": the built site works at a domain root (prostudio-app.github.io) and in subfolders
export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss()],
  // mediabunny (~500 KB) is loaded on demand, so the large chunk never blocks the first screen
  build: { target: "es2022", sourcemap: true, chunkSizeWarningLimit: 600 },
  worker: { format: "es" },
  test: { include: ["src/**/*.test.ts"], environment: "node" },
});
