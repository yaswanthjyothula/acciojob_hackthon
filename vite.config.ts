import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/** Writes sw.js with the exact list of built files, so the whole app is there offline after one visit. */
function serviceWorker(): Plugin {
  return {
    name: "krikbuzz-sw",
    apply: "build",
    generateBundle(_, bundle) {
      const built = Object.keys(bundle).filter((f) => !f.endsWith(".map") && !f.endsWith(".woff") && f !== "index.html").map((f) => `/${f}`);
      const files = ["/", ...built, ...readdirSync("public").filter((f) => /\.(png|svg|webmanifest)$/.test(f)).map((f) => `/${f}`)];
      const version = createHash("sha256").update(files.join()).digest("hex").slice(0, 10);
      const source = readFileSync("src/sw.js", "utf8").replace("__FILES__", JSON.stringify(files)).replace("__VERSION__", version);
      this.emitFile({ type: "asset", fileName: "sw.js", source });
    },
  };
}

export default defineConfig({
  plugins: [react(), serviceWorker()],
  build: { target: "es2022", chunkSizeWarningLimit: 700 },
  // npm run preview serves the production build against the API that npm run dev starts.
  preview: { port: 4173, proxy: { "/api": "http://localhost:8787", "/ws": { target: "ws://localhost:8787", ws: true } } },
  test: { testTimeout: 15_000, hookTimeout: 30_000, globalSetup: "tests/setup.ts", maxWorkers: 4 }, // each worker holds a whole Postgres in memory
} as any);
