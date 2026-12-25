import { defineConfig, type Plugin } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { createHash } from "node:crypto";

/**
 * Generates sw.js after the build: precaches the app shell and every built asset, and caches the
 * MediaPipe engine and models on first use, so the app opens and works offline. The cache name is a
 * hash of the asset list, so a new deploy replaces the old cache.
 */
function serviceWorker(): Plugin {
  return {
    name: "prostudio-sw",
    apply: "build",
    generateBundle(_opts, bundle) {
      const files = Object.keys(bundle).filter((f) => !f.endsWith(".map"));
      const shell = ["./", "./index.html", "./manifest.webmanifest", "./icons/icon-192.png", "./icons/icon-512.png", ...files.map((f) => "./" + f)];
      const version = createHash("sha256").update(files.sort().join("|")).digest("hex").slice(0, 12);
      const code = `// generated at build time: offline cache for Pro Studio
const CACHE = "prostudio-${version}";
const SHELL = ${JSON.stringify([...new Set(shell)])};
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("prostudio-") && k !== CACHE && k !== "prostudio-ml").map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  // vision engine and models: big, versioned by file name, cached on first use
  if (/\\/(mediapipe|models)\\//.test(url.pathname)) {
    e.respondWith(caches.open("prostudio-ml").then(async (c) => (await c.match(e.request)) || fetch(e.request).then((r) => { if (r.ok) c.put(e.request, r.clone()); return r; })));
    return;
  }
  // the page itself: network first (fresh deploys), cached copy when offline
  if (e.request.mode === "navigate") {
    e.respondWith(fetch(e.request).catch(() => caches.match("./index.html")));
    return;
  }
  e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request)));
});
`;
      this.emitFile({ type: "asset", fileName: "sw.js", source: code });
    },
  };
}

// base "./": the built site works at a domain root (prostudio-app.github.io) and in subfolders
export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss(), serviceWorker()],
  // mediabunny (~500 KB) is loaded on demand, so the large chunk never blocks the first screen
  build: { target: "es2022", sourcemap: true, chunkSizeWarningLimit: 600 },
  worker: { format: "es" },
  test: { include: ["src/**/*.test.ts"], environment: "node" },
});
