import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { pages } from "./vite/pages.ts";
import { serviceWorker } from "./vite/service-worker.ts";

/** The headers Vercel adds to every page. `npm run preview` sends them too, so a rule that breaks the app shows up here first. */
const headers = () => {
  const rules: { source: string; headers: { key: string; value: string }[] }[] = JSON.parse(
    readFileSync("vercel.json", "utf8"),
  ).headers;
  return Object.fromEntries(rules.find((r) => r.source === "/(.*)")!.headers.map((h) => [h.key, h.value]));
};

export default defineConfig({
  plugins: [react(), pages(), serviceWorker()],
  // Safari 15.4 is the last one an iPhone 6s or 7 gets, and plenty of those are still in use.
  build: { target: ["es2022", "safari15.4"], chunkSizeWarningLimit: 700 },
  // npm run preview serves the production build against the API that npm run dev starts.
  preview: {
    port: 4173,
    headers: headers(),
    proxy: { "/api": "http://localhost:8787", "/ws": { target: "ws://localhost:8787", ws: true } },
  },
  test: { testTimeout: 15_000, hookTimeout: 30_000, globalSetup: "tests/setup.ts", maxWorkers: 4 }, // each worker holds a whole Postgres in memory
});
