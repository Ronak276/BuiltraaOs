import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

// On Windows, opening a folder with mismatched casing (e.g. BuiltraaOS vs BuiltraaOs)
// causes Vite/TanStack Start route matching to return 404. Always spawn Vite with
// the exact on-disk casing so `npm run dev` works from any terminal path.
const realCwd = fs.realpathSync.native(process.cwd());
const viteBin = path.join(realCwd, "node_modules", "vite", "bin", "vite.js");
const args = process.argv.slice(2);

const child = spawn(process.execPath, [viteBin, ...args], {
  cwd: realCwd,
  stdio: "inherit",
  env: {
    ...process.env,
    NODE_OPTIONS: process.env.NODE_OPTIONS || "--max-old-space-size=4096",
  },
});

child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  process.exit(code ?? 0);
});
