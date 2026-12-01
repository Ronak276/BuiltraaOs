// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - tanstackStart, viteReact, tailwindcss, tsConfigPaths, nitro (build-only using cloudflare as a default target),
//     componentTagger (dev-only), VITE_* env injection, @ path alias, React/TanStack dedupe,
//     error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import fs from "node:fs";
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

// On Windows, mismatched folder casing in cwd (e.g. BuiltraaOS vs BuiltraaOs) causes
// Vite + TanStack Start SSR route matching to 404 on every request. Normalize cwd to
// the real on-disk casing before Vite and plugins read process.cwd().
try {
  const realCwd = fs.realpathSync.native(process.cwd());
  if (realCwd !== process.cwd()) {
    process.chdir(realCwd);
  }
} catch {
  // Ignore if cwd cannot be resolved
}

export default defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  vite: {
    optimizeDeps: {
      include: [
        "lucide-react",
        "framer-motion",
        "recharts",
        "date-fns",
        "sonner",
      ],
    },
  },
});
