// Builds the app, serves dist/ with `vite preview`, runs every plan in tests/e2e/*.json.
// Usage: npm run test:e2e   (MEDIA=dir to reuse test clips; made by tests/make_media.sh if missing)
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const media = process.env.MEDIA || path.join(os.tmpdir(), "pro_studio_media");
const run = (cmd, args, env = {}) => spawnSync(cmd, args, { cwd: root, stdio: "inherit", env: { ...process.env, ...env } });

if (!fs.existsSync(path.join(media, "broken.mp4"))) run("bash", ["tests/make_media.sh"], { MEDIA: media });
if (run("npm", ["run", "build", "--silent", "--", "--logLevel", "warn"]).status !== 0) process.exit(1);

// start vite directly (npx can take long on a busy machine) and keep its output for diagnosis
const logPath = path.join(os.tmpdir(), "pro_studio_preview.log");
const log = fs.openSync(logPath, "w");
const server = spawn(path.join(root, "node_modules/.bin/vite"), ["preview", "--port", "8766", "--strictPort", "--host", "127.0.0.1"], { cwd: root, detached: true, stdio: ["ignore", log, log] });
let failed = 0;
try {
  let up = false;
  for (let i = 0; i < 360 && !up; i++) { // up to 90 s
    await new Promise((r) => setTimeout(r, 250));
    try { up = (await fetch("http://127.0.0.1:8766/")).ok; } catch { /* starting */ }
  }
  if (!up) throw new Error("preview server did not start:\n" + fs.readFileSync(logPath, "utf8"));
  const only = process.argv[2];
  const plans = fs.readdirSync(path.join(root, "tests/e2e")).filter((f) => f.endsWith(".json") && !f.startsWith("_") && (!only || f.includes(only))).sort();
  for (const f of plans) {
    console.log(`\n=== ${f}`);
    const r = run("node", ["tests/cdp.mjs", path.join("tests/e2e", f)], { MEDIA: media });
    if (r.status !== 0) failed++;
  }
  console.log(`\n${plans.length - failed}/${plans.length} plans passed`);
} finally {
  try { process.kill(-server.pid, "SIGTERM"); } catch { /* already stopped */ }
}
process.exit(failed ? 1 : 0);
