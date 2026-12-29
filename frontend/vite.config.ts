import { shellStamp } from "./scripts/shellStamp.mjs";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const apiTarget = process.env.VITE_API_TARGET || "http://127.0.0.1:8000";

/** Give the service worker this build's file list, and a version that changes whenever the build does. */
function stampServiceWorker(): Plugin {
  return {
    name: "aaj-stamp-sw",
    apply: "build",
    closeBundle() {
      const dist = new URL("./dist/", import.meta.url);
      const assets = readdirSync(new URL("assets/", dist)).sort().map((name) => `./assets/${name}`);
      const swPath = new URL("sw.js", dist);
      const source = readFileSync(swPath, "utf8");
      const hash = shellStamp(dist, assets, source);
      const stamped = source
        .replace(/const VERSION = "([^"]+)";/, `const VERSION = "$1-${hash}";`)
        .replace("const BUILD_ASSETS = [];", `const BUILD_ASSETS = ${JSON.stringify(assets, null, 2)};`);
      if (!stamped.includes(hash) || !stamped.includes(assets[0])) {
        throw new Error("sw.js has no VERSION or BUILD_ASSETS line to stamp");
      }
      writeFileSync(swPath, stamped);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), stampServiceWorker()],
  base: "/",
  server: {
    port: 5173,
    proxy: {
      "/api": apiTarget,
      "/health": apiTarget,
    },
  },
  build: {
    outDir: "dist",
    manifest: true, // This manifest is checked into the deployable bundle.
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          react: ["react", "react-dom"],
          icons: ["lucide-react"],
        },
      },
    },
  },
});
