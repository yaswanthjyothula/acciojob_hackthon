import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import type { Plugin } from "vite";

/** Writes sw.js with the exact list of built files, so the whole app is there offline after one visit. */
export function serviceWorker(): Plugin {
  return {
    name: "krikbuzz-sw",
    apply: "build",
    generateBundle(_, bundle) {
      // "/" is the one page kept: offline, it stands in for every address. .woff is only for browsers too old for this app.
      const built = Object.keys(bundle)
        .filter((file) => !/\.(map|woff|html)$/.test(file))
        .map((file) => `/${file}`);
      const files = [
        "/",
        ...built,
        ...readdirSync("public")
          .filter((file) => /^(icon|badge|app)\S*\.(png|svg|webmanifest)$/.test(file))
          .map((file) => `/${file}`),
      ];
      const version = createHash("sha256").update(files.join()).digest("hex").slice(0, 10);
      const source = readFileSync("src/sw.js", "utf8")
        .replace("__FILES__", JSON.stringify(files))
        .replace("__VERSION__", version);
      this.emitFile({ type: "asset", fileName: "sw.js", source });
    },
  };
}
