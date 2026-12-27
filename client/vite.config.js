import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

// Precaching the actual hashed production assets avoids guessing file names.
function offlineShell() {
  return {
    name: "offline-scorecard-shell",
    apply: "build",
    enforce: "post",
    generateBundle(_options, bundle) {
      const paths = ["/", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png",
        ...Object.keys(bundle).filter(name => name.startsWith("assets/")).map(name => "/" + name)].sort();
      const version = createHash("sha256").update(JSON.stringify(paths)).digest("hex").slice(0, 12);
      const source = readFileSync(new URL("./src/service-worker.js", import.meta.url), "utf8")
        .replace("__SHELL_CACHE__", "cb-shell-" + version).replace("__SHELL_PATHS__", JSON.stringify(paths));
      this.emitFile({ type: "asset", fileName: "sw.js", source });
    }
  };
}
export default defineConfig({
  plugins: [react(), offlineShell()],
  server: {
    proxy: {
      "/api": "http://127.0.0.1:4000",
      "/ws": { target: "ws://127.0.0.1:4000", ws: true }
    }
  }
});