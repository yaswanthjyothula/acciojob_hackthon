import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import type { Plugin } from "vite";

const list = (folder: string, keep: (file: string) => boolean) => readdirSync(folder).filter(keep).sort();

/** Writes sw.js with the exact list of built files, so the whole app is there offline after one visit. */
export function serviceWorker(): Plugin {
  return {
    name: "krikbuzz-sw",
    apply: "build",
    // The finished folder is read, not Vite's own list: that still holds chunks which turn out empty and are never
    // written. One missing file is enough to stop a browser installing the worker.
    writeBundle({ dir = "dist" }) {
      const files = [
        // "/" is the one page kept: offline, it stands in for every address.
        "/",
        // .woff is only for browsers too old for this app.
        ...list(`${dir}/assets`, (file) => !/\.(map|woff)$/.test(file)).map((file) => `/assets/${file}`),
        ...list("public", (file) => /^(icon|badge|app)\S*\.(png|svg|webmanifest)$/.test(file)).map(
          (file) => `/${file}`,
        ),
      ];
      const version = createHash("sha256").update(files.join()).digest("hex").slice(0, 10);
      const source = readFileSync("src/sw.js", "utf8")
        .replace("__FILES__", JSON.stringify(files))
        .replace("__VERSION__", version);
      writeFileSync(`${dir}/sw.js`, source);
    },
  };
}
