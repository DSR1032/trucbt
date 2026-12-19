// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import fs from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

function syncPdfJsAssets(): Plugin {
  return {
    name: "sync-pdfjs-assets",
    configResolved() {
      const pkgRoot = path.resolve("node_modules/pdfjs-dist");
      const pkgJsonPath = path.join(pkgRoot, "package.json");
      if (!fs.existsSync(pkgJsonPath)) return;
      const version =
        (JSON.parse(fs.readFileSync(pkgJsonPath, "utf8")) as { version?: string }).version ?? "";
      const pubRoot = path.resolve("public/pdfjs");
      const marker = path.join(pubRoot, ".version");
      if (fs.existsSync(marker) && fs.readFileSync(marker, "utf8").trim() === version) return;
      for (const dir of ["wasm", "standard_fonts", "cmaps"]) {
        const src = path.join(pkgRoot, dir);
        const dst = path.join(pubRoot, dir);
        if (!fs.existsSync(src)) continue;
        fs.rmSync(dst, { recursive: true, force: true });
        fs.cpSync(src, dst, { recursive: true });
      }
      fs.mkdirSync(pubRoot, { recursive: true });
      fs.writeFileSync(marker, `${version}\n`, "utf8");
    },
  };
}

export default defineConfig({
  plugins: [syncPdfJsAssets()],
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
});
